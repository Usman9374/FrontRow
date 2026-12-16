-- ============================================================================
-- FrontRow Oracle PL/SQL: Functions, Triggers, Procedures & Scheduler Job
-- ============================================================================

-- 1. Function: fn_apply_promo
-- Validates promo code against event, date window, and usage limit; returns discount in paisa.
CREATE OR REPLACE FUNCTION fn_apply_promo (
  p_code     IN VARCHAR2,
  p_event_id IN NUMBER,
  p_subtotal IN NUMBER
) RETURN NUMBER IS
  v_promo promo_codes%ROWTYPE;
BEGIN
  IF p_code IS NULL OR TRIM(p_code) IS NULL THEN
    RETURN 0;
  END IF;

  BEGIN
    SELECT *
      INTO v_promo
      FROM promo_codes
     WHERE UPPER(code) = UPPER(TRIM(p_code));
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20020, 'That promo code does not exist.');
  END;

  IF v_promo.event_id IS NOT NULL AND v_promo.event_id <> p_event_id THEN
    RAISE_APPLICATION_ERROR(-20020, 'That code is not valid for this event.');
  END IF;

  IF v_promo.active = 'N' THEN
    RAISE_APPLICATION_ERROR(-20020, 'That promo code is paused right now.');
  END IF;

  IF SYSTIMESTAMP < v_promo.valid_from OR SYSTIMESTAMP > v_promo.valid_to THEN
    RAISE_APPLICATION_ERROR(-20020, 'That promo code has expired.');
  END IF;

  IF v_promo.used_count >= v_promo.usage_limit THEN
    RAISE_APPLICATION_ERROR(-20020, 'That promo code has been used up.');
  END IF;

  IF v_promo.kind = 'PERCENT' THEN
    RETURN FLOOR((p_subtotal * v_promo.amount) / 100);
  ELSE
    RETURN LEAST(v_promo.amount, p_subtotal);
  END IF;
END fn_apply_promo;
/

-- 2. Function: fn_occupancy_pct
-- Sold confirmed tickets divided by venue capacity * 100, rounded to 1 decimal place.
CREATE OR REPLACE FUNCTION fn_occupancy_pct (
  p_event_id IN NUMBER
) RETURN NUMBER IS
  v_sold NUMBER := 0;
  v_cap  NUMBER := 0;
BEGIN
  SELECT NVL(SUM(bi.qty), 0)
    INTO v_sold
    FROM bookings b
    JOIN booking_items bi ON bi.booking_id = b.booking_id
   WHERE b.event_id = p_event_id
     AND b.status = 'CONFIRMED';

  SELECT NVL(SUM(z.capacity), 0)
    INTO v_cap
    FROM events e
    JOIN zones z ON z.venue_id = e.venue_id
   WHERE e.event_id = p_event_id;

  IF v_cap <= 0 THEN
    RETURN 0;
  END IF;

  RETURN ROUND((v_sold / v_cap) * 100, 1);
END fn_occupancy_pct;
/

-- 3. Trigger: trg_bookings_bi (BEFORE INSERT on BOOKINGS)
-- Rejects bookings for non-PUBLISHED events or outside the event's sale window.
CREATE OR REPLACE TRIGGER trg_bookings_bi
BEFORE INSERT ON bookings
FOR EACH ROW
DECLARE
  v_status     events.status%TYPE;
  v_sale_start events.sale_start%TYPE;
  v_sale_end   events.sale_end%TYPE;
  v_ts         TIMESTAMP WITH TIME ZONE := NVL(:NEW.created_at, SYSTIMESTAMP);
BEGIN
  SELECT status, sale_start, sale_end
    INTO v_status, v_sale_start, v_sale_end
    FROM events
   WHERE event_id = :NEW.event_id;

  IF v_status <> 'PUBLISHED' THEN
    RAISE_APPLICATION_ERROR(-20030, 'Bookings are only allowed for published events.');
  END IF;

  IF v_ts < v_sale_start THEN
    RAISE_APPLICATION_ERROR(-20031, 'Tickets for this event are not on sale yet.');
  END IF;

  IF v_ts > v_sale_end THEN
    RAISE_APPLICATION_ERROR(-20032, 'Sales for this event have closed.');
  END IF;
END trg_bookings_bi;
/

-- 4. Trigger: trg_bookings_au_audit (AFTER UPDATE OF status on BOOKINGS)
-- Automatically logs BOOKING_CANCELLED to AUDIT_LOG when a booking transitions to CANCELLED.
CREATE OR REPLACE TRIGGER trg_bookings_au_audit
AFTER UPDATE OF status ON bookings
FOR EACH ROW
WHEN (OLD.status <> 'CANCELLED' AND NEW.status = 'CANCELLED')
DECLARE
  v_actor_name users.full_name%TYPE;
BEGIN
  BEGIN
    SELECT full_name INTO v_actor_name FROM users WHERE user_id = :NEW.user_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      v_actor_name := 'customer';
  END;

  INSERT INTO audit_log (
    actor_id, actor_name, action, entity, entity_id, client_request_id, details
  ) VALUES (
    :NEW.user_id,
    v_actor_name,
    'BOOKING_CANCELLED',
    'BOOKING',
    TO_CHAR(:NEW.booking_id),
    :NEW.client_request_id,
    :NEW.ref || ': seats released'
  );
END trg_bookings_au_audit;
/

-- 5. Procedure: sp_release_expired_holds (Explicit Cursor + Autonomous Transaction)
-- Loops over ACTIVE holds past hold_until, marks them EXPIRED, frees seats, bumps version,
-- and writes HOLD_EXPIRED audit rows as 'system'.
CREATE OR REPLACE PROCEDURE sp_release_expired_holds (
  p_event_id IN NUMBER DEFAULT NULL
) IS
  PRAGMA AUTONOMOUS_TRANSACTION;

  CURSOR c_expired IS
    SELECT hold_id, event_id
      FROM holds
     WHERE status = 'ACTIVE'
       AND hold_until <= SYSTIMESTAMP
       AND (p_event_id IS NULL OR event_id = p_event_id)
     FOR UPDATE SKIP LOCKED;

  v_ver   NUMBER;
  v_lines NUMBER;
BEGIN
  FOR r IN c_expired LOOP
    UPDATE holds
       SET status = 'EXPIRED'
     WHERE hold_id = r.hold_id;

    UPDATE events
       SET seat_version = seat_version + 1
     WHERE event_id = r.event_id
     RETURNING seat_version INTO v_ver;

    INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
    SELECT es.event_id, v_ver, s.ext_id, 'available'
      FROM event_seats es
      JOIN seats s ON s.seat_id = es.seat_id
     WHERE es.hold_id = r.hold_id
       AND es.status = 'held';

    UPDATE event_seats
       SET status = 'available',
           hold_id = NULL,
           hold_until = NULL,
           version = v_ver
     WHERE hold_id = r.hold_id
       AND status = 'held';

    SELECT COUNT(*) INTO v_lines FROM hold_items WHERE hold_id = r.hold_id;

    INSERT INTO audit_log (
      actor_id, actor_name, action, entity, entity_id, client_request_id, details
    ) VALUES (
      NULL,
      'system',
      'HOLD_EXPIRED',
      'HOLD',
      r.hold_id,
      NULL,
      TO_CHAR(v_lines) || ' line(s) released'
    );
  END LOOP;

  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_release_expired_holds;
/

-- 6. Procedure: sp_hold_seats
-- Atomically locks seats with FOR UPDATE NOWAIT (mapping ORA-00054 to -20001 SEAT_TAKEN),
-- checks standing capacity, creates HOLDS + HOLD_ITEMS, bumps seat_version, logs HOLD_CREATED.
CREATE OR REPLACE PROCEDURE sp_hold_seats (
  p_event_id      IN  NUMBER,
  p_user_id       IN  NUMBER,
  p_request_id    IN  VARCHAR2,
  p_seat_ids_json IN  CLOB,
  p_standing_json IN  CLOB,
  o_hold_id       OUT VARCHAR2,
  o_replayed      OUT NUMBER
) IS
  e_resource_busy EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_resource_busy, -54);

  v_existing_id     holds.hold_id%TYPE;
  v_existing_status holds.status%TYPE;
  v_existing_until  holds.hold_until%TYPE;

  v_ev_status   events.status%TYPE;
  v_sale_start  events.sale_start%TYPE;
  v_sale_end    events.sale_end%TYPE;
  v_starts_at   events.starts_at%TYPE;
  v_max_order   events.max_per_order%TYPE;
  v_venue_id    events.venue_id%TYPE;
  v_paused      events.sales_paused%TYPE;

  v_seat_count    NUMBER := 0;
  v_standing_qty  NUMBER := 0;
  v_total_qty     NUMBER := 0;
  v_limit         NUMBER := 6;
  v_zone_count    NUMBER := 0;
  v_found_seats   NUMBER := 0;
  v_taken_labels  VARCHAR2(4000);
  v_subtotal      NUMBER := 0;
  v_new_ver       NUMBER;
  v_hold_until    TIMESTAMP WITH TIME ZONE;
  v_hold_id       VARCHAR2(24);
  v_details_items VARCHAR2(400) := '';
  v_user_name     users.full_name%TYPE;
BEGIN
  -- Expire overdue holds for this event first
  sp_release_expired_holds(p_event_id);

  -- 1) Idempotent hold retry by (user_id, request_id)
  BEGIN
    SELECT hold_id, status, hold_until
      INTO v_existing_id, v_existing_status, v_existing_until
      FROM holds
     WHERE user_id = p_user_id
       AND request_id = p_request_id;

    IF v_existing_status = 'ACTIVE' AND v_existing_until > SYSTIMESTAMP THEN
      o_hold_id := v_existing_id;
      o_replayed := 1;
      RETURN;
    ELSE
      RAISE_APPLICATION_ERROR(-20003, 'That hold has ended. Pick your seats again.');
    END IF;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      NULL;
  END;

  -- 2) Verify event exists, is PUBLISHED, and is inside the sale window
  BEGIN
    SELECT status, sale_start, sale_end, starts_at, max_per_order, venue_id, sales_paused
      INTO v_ev_status, v_sale_start, v_sale_end, v_starts_at, v_max_order, v_venue_id, v_paused
      FROM events
     WHERE event_id = p_event_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20014, 'That event is not on sale.');
  END;

  IF v_ev_status <> 'PUBLISHED' THEN
    RAISE_APPLICATION_ERROR(-20014, 'That event is not on sale.');
  END IF;

  IF v_paused = 'Y' THEN
    RAISE_APPLICATION_ERROR(-20040, 'The organizer has paused ticket sales for now. Try again later.');
  END IF;

  IF SYSTIMESTAMP < v_sale_start THEN
    RAISE_APPLICATION_ERROR(-20015, 'Tickets for this event are not on sale yet.');
  END IF;

  IF SYSTIMESTAMP > v_sale_end OR v_starts_at < SYSTIMESTAMP THEN
    RAISE_APPLICATION_ERROR(-20016, 'Sales for this event have closed.');
  END IF;

  SELECT COUNT(*) INTO v_zone_count FROM zones WHERE venue_id = v_venue_id;
  IF v_zone_count = 0 THEN
    RAISE_APPLICATION_ERROR(-20017, 'This venue has no seat map yet.');
  END IF;

  -- Count requested seats & standing qty
  SELECT COUNT(*)
    INTO v_seat_count
    FROM JSON_TABLE(NVL(p_seat_ids_json, '[]'), '$[*]' COLUMNS (seat_ext_id VARCHAR2(80) PATH '$'));

  SELECT NVL(SUM(qty), 0)
    INTO v_standing_qty
    FROM JSON_TABLE(
      NVL(p_standing_json, '[]'),
      '$[*]'
      COLUMNS (
        zone_ext_id VARCHAR2(64) PATH '$.zoneId',
        qty         NUMBER       PATH '$.qty'
      )
    );

  v_total_qty := v_seat_count + v_standing_qty;
  IF v_total_qty = 0 THEN
    RAISE_APPLICATION_ERROR(-20018, 'Pick at least one seat.');
  END IF;

  v_limit := LEAST(6, v_max_order);
  IF v_total_qty > v_limit THEN
    RAISE_APPLICATION_ERROR(-20019, 'You can book up to ' || v_limit || ' tickets per order for this event.');
  END IF;

  -- Check duplicate seatIds in input
  DECLARE
    v_distinct_seats NUMBER;
  BEGIN
    SELECT COUNT(DISTINCT seat_ext_id)
      INTO v_distinct_seats
      FROM JSON_TABLE(NVL(p_seat_ids_json, '[]'), '$[*]' COLUMNS (seat_ext_id VARCHAR2(80) PATH '$'));
    IF v_distinct_seats <> v_seat_count THEN
      RAISE_APPLICATION_ERROR(-20021, 'The same seat is listed twice.');
    END IF;
  END;

  -- 3) Seated selection: verify all exist, then lock EVENT_SEATS FOR UPDATE NOWAIT
  IF v_seat_count > 0 THEN
    SELECT COUNT(*)
      INTO v_found_seats
      FROM seats s
      JOIN zones z ON z.zone_id = s.zone_id
     WHERE z.venue_id = v_venue_id
       AND s.ext_id IN (
         SELECT seat_ext_id
           FROM JSON_TABLE(p_seat_ids_json, '$[*]' COLUMNS (seat_ext_id VARCHAR2(80) PATH '$'))
       );

    IF v_found_seats <> v_seat_count THEN
      DECLARE
        v_missing_id VARCHAR2(80);
      BEGIN
        SELECT jt.seat_ext_id
          INTO v_missing_id
          FROM JSON_TABLE(p_seat_ids_json, '$[*]' COLUMNS (seat_ext_id VARCHAR2(80) PATH '$')) jt
         WHERE NOT EXISTS (
           SELECT 1
             FROM seats s
             JOIN zones z ON z.zone_id = s.zone_id
            WHERE z.venue_id = v_venue_id
              AND s.ext_id = jt.seat_ext_id
         )
           AND ROWNUM = 1;
        RAISE_APPLICATION_ERROR(-20022, 'Seat ' || v_missing_id || ' does not exist.');
      END;
    END IF;

    BEGIN
      DECLARE
        v_seat_ids SYS.ODCINUMBERLIST;
        v_st       event_seats.status%TYPE;
        v_lbl      seats.seat_label%TYPE;
      BEGIN
        SELECT s.seat_id
          BULK COLLECT INTO v_seat_ids
          FROM seats s
          JOIN zones z ON z.zone_id = s.zone_id
         WHERE z.venue_id = v_venue_id
           AND s.ext_id IN (
             SELECT seat_ext_id
               FROM JSON_TABLE(p_seat_ids_json, '$[*]' COLUMNS (seat_ext_id VARCHAR2(80) PATH '$'))
           )
         ORDER BY s.seat_id;

        v_taken_labels := NULL;
        FOR i IN 1..v_seat_ids.COUNT LOOP
          SELECT status
            INTO v_st
            FROM event_seats
           WHERE event_id = p_event_id
             AND seat_id = v_seat_ids(i)
             FOR UPDATE NOWAIT;

          IF v_st <> 'available' THEN
            SELECT seat_label INTO v_lbl FROM seats WHERE seat_id = v_seat_ids(i);
            IF v_taken_labels IS NULL THEN
              v_taken_labels := v_lbl;
            ELSIF LENGTH(v_taken_labels) < 3500 THEN
              v_taken_labels := v_taken_labels || ', ' || v_lbl;
            END IF;
          END IF;
        END LOOP;
      END;
    EXCEPTION
      WHEN e_resource_busy THEN
        RAISE_APPLICATION_ERROR(-20001, 'Selected seat was just taken by someone else.');
    END;

    IF v_taken_labels IS NOT NULL THEN
      IF INSTR(v_taken_labels, ',') > 0 THEN
        RAISE_APPLICATION_ERROR(-20001, 'Seats ' || v_taken_labels || ' were just taken by someone else.');
      ELSE
        RAISE_APPLICATION_ERROR(-20001, 'Seat ' || v_taken_labels || ' was just taken by someone else.');
      END IF;
    END IF;
  END IF;

  -- 4) Standing selection: validate zones & lock zone rows to serialize capacity check
  IF v_standing_qty > 0 THEN
    FOR r_st IN (
      SELECT jt.zone_ext_id, jt.qty
        FROM JSON_TABLE(
          p_standing_json,
          '$[*]'
          COLUMNS (
            zone_ext_id VARCHAR2(64) PATH '$.zoneId',
            qty         NUMBER       PATH '$.qty'
          )
        ) jt
       ORDER BY jt.zone_ext_id
    ) LOOP
      DECLARE
        v_z_id      zones.zone_id%TYPE;
        v_z_name    zones.name%TYPE;
        v_z_cap     zones.capacity%TYPE;
        v_z_stand   zones.is_standing%TYPE;
        v_z_tier    zones.tier%TYPE;
        v_tier_id   ticket_tiers.tier_id%TYPE;
        v_booked    NUMBER := 0;
        v_held      NUMBER := 0;
        v_left      NUMBER := 0;
      BEGIN
        BEGIN
          SELECT zone_id, name, capacity, is_standing, tier
            INTO v_z_id, v_z_name, v_z_cap, v_z_stand, v_z_tier
            FROM zones
           WHERE venue_id = v_venue_id
             AND ext_id = r_st.zone_ext_id
             FOR UPDATE;
        EXCEPTION
          WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20023, 'That standing area does not exist.');
        END;

        IF v_z_stand <> 'Y' THEN
          RAISE_APPLICATION_ERROR(-20023, 'That standing area does not exist.');
        END IF;

        SELECT tier_id INTO v_tier_id FROM ticket_tiers WHERE event_id = p_event_id AND tier_key = v_z_tier;

        SELECT NVL(SUM(bi.qty), 0)
          INTO v_booked
          FROM bookings b
          JOIN booking_items bi ON bi.booking_id = b.booking_id
         WHERE b.event_id = p_event_id
           AND b.status = 'CONFIRMED'
           AND bi.zone_id = v_z_id
           AND bi.seat_id IS NULL;

        SELECT NVL(SUM(hi.qty), 0)
          INTO v_held
          FROM holds h
          JOIN hold_items hi ON hi.hold_id = h.hold_id
         WHERE h.event_id = p_event_id
           AND h.status = 'ACTIVE'
           AND h.hold_until > SYSTIMESTAMP
           AND hi.zone_id = v_z_id
           AND hi.seat_id IS NULL;

        v_left := GREATEST(0, v_z_cap - v_booked - v_held);
        IF v_left < r_st.qty THEN
          IF v_left = 0 THEN
            RAISE_APPLICATION_ERROR(-20001, v_z_name || ' just sold out.');
          ELSIF v_left = 1 THEN
            RAISE_APPLICATION_ERROR(-20001, 'Only 1 place left in ' || v_z_name || '.');
          ELSE
            RAISE_APPLICATION_ERROR(-20001, 'Only ' || v_left || ' places left in ' || v_z_name || '.');
          END IF;
        END IF;
      END;
    END LOOP;
  END IF;

  -- 5) All checks passed: allocate hold ID, update seats, insert HOLDS + HOLD_ITEMS
  v_hold_id := 'H-' || UPPER(TRIM(TO_CHAR(268435456 + seq_hold_id.NEXTVAL, 'FMXXXXXXXX')));
  v_hold_until := SYSTIMESTAMP + NUMTODSINTERVAL(10, 'MINUTE');

  UPDATE events
     SET seat_version = seat_version + 1
   WHERE event_id = p_event_id
   RETURNING seat_version INTO v_new_ver;

  INSERT INTO holds (hold_id, request_id, user_id, event_id, status, hold_until, subtotal)
  VALUES (v_hold_id, p_request_id, p_user_id, p_event_id, 'ACTIVE', v_hold_until, 0);

  -- Insert seated HOLD_ITEMS & mark EVENT_SEATS as held
  IF v_seat_count > 0 THEN
    FOR r_s IN (
      SELECT s.seat_id, s.ext_id, s.seat_label, z.zone_id, tt.tier_id, tt.price
        FROM JSON_TABLE(p_seat_ids_json, '$[*]' COLUMNS (ord FOR ORDINALITY, seat_ext_id VARCHAR2(80) PATH '$')) jt
        JOIN seats s ON s.ext_id = jt.seat_ext_id
        JOIN zones z ON z.zone_id = s.zone_id AND z.venue_id = v_venue_id
        JOIN ticket_tiers tt ON tt.event_id = p_event_id AND tt.tier_key = z.tier
       ORDER BY jt.ord
    ) LOOP
      INSERT INTO hold_items (hold_id, seat_id, zone_id, tier_id, qty, unit_price)
      VALUES (v_hold_id, r_s.seat_id, r_s.zone_id, r_s.tier_id, 1, r_s.price);

      UPDATE event_seats
         SET status = 'held',
             hold_id = v_hold_id,
             hold_until = v_hold_until,
             version = v_new_ver
       WHERE event_id = p_event_id
         AND seat_id = r_s.seat_id;

      INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
      VALUES (p_event_id, v_new_ver, r_s.ext_id, 'held');

      v_subtotal := v_subtotal + r_s.price;
      IF LENGTH(v_details_items) = 0 THEN
        v_details_items := r_s.seat_label;
      ELSIF LENGTH(v_details_items) < 300 THEN
        v_details_items := v_details_items || ', ' || r_s.seat_label;
      END IF;
    END LOOP;
  END IF;

  -- Insert standing HOLD_ITEMS
  IF v_standing_qty > 0 THEN
    FOR r_st IN (
      SELECT z.zone_id, z.name AS zone_name, tt.tier_id, tt.price, jt.qty
        FROM JSON_TABLE(
          p_standing_json,
          '$[*]'
          COLUMNS (
            ord         FOR ORDINALITY,
            zone_ext_id VARCHAR2(64) PATH '$.zoneId',
            qty         NUMBER       PATH '$.qty'
          )
        ) jt
        JOIN zones z ON z.venue_id = v_venue_id AND z.ext_id = jt.zone_ext_id
        JOIN ticket_tiers tt ON tt.event_id = p_event_id AND tt.tier_key = z.tier
       ORDER BY jt.ord
    ) LOOP
      INSERT INTO hold_items (hold_id, seat_id, zone_id, tier_id, qty, unit_price)
      VALUES (v_hold_id, NULL, r_st.zone_id, r_st.tier_id, r_st.qty, r_st.price);

      v_subtotal := v_subtotal + (r_st.price * r_st.qty);
      DECLARE
        v_lbl VARCHAR2(150) := TO_CHAR(r_st.qty) || 'x ' || r_st.zone_name;
      BEGIN
        IF LENGTH(v_details_items) = 0 THEN
          v_details_items := v_lbl;
        ELSIF LENGTH(v_details_items) < 300 THEN
          v_details_items := v_details_items || ', ' || v_lbl;
        END IF;
      END;
    END LOOP;
  END IF;

  UPDATE holds SET subtotal = v_subtotal WHERE hold_id = v_hold_id;

  -- Organizer tier rules: hidden tiers are guest-list only; capped tiers stop at the cap
  -- (confirmed tickets + live holds, this one included). Raising here rolls the hold back.
  FOR r_t IN (
    SELECT tt.tier_id, tt.name, tt.qty_cap, tt.visibility
      FROM ticket_tiers tt
     WHERE tt.tier_id IN (SELECT tier_id FROM hold_items WHERE hold_id = v_hold_id)
       FOR UPDATE OF tt.qty_cap
  ) LOOP
    IF r_t.visibility = 'HIDDEN' THEN
      RAISE_APPLICATION_ERROR(-20042, r_t.name || ' tickets are not on public sale.');
    END IF;
    IF r_t.qty_cap IS NOT NULL THEN
      DECLARE
        v_used NUMBER;
      BEGIN
        SELECT NVL(SUM(qty), 0) INTO v_used FROM (
          SELECT bi.qty FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
           WHERE bi.tier_id = r_t.tier_id AND b.status = 'CONFIRMED'
          UNION ALL
          SELECT hi.qty FROM hold_items hi JOIN holds h ON h.hold_id = hi.hold_id
           WHERE hi.tier_id = r_t.tier_id AND h.status = 'ACTIVE' AND h.hold_until > SYSTIMESTAMP
        );
        IF v_used > r_t.qty_cap THEN
          RAISE_APPLICATION_ERROR(-20041, r_t.name || ' has sold out.');
        END IF;
      END;
    END IF;
  END LOOP;

  SELECT full_name INTO v_user_name FROM users WHERE user_id = p_user_id;

  INSERT INTO audit_log (
    actor_id, actor_name, action, entity, entity_id, client_request_id, details
  ) VALUES (
    p_user_id,
    v_user_name,
    'HOLD_CREATED',
    'HOLD',
    v_hold_id,
    NULL,
    SUBSTR(
      v_details_items || ' until ' ||
      TO_CHAR(CAST(v_hold_until AT TIME ZONE 'Asia/Karachi' AS DATE), 'FMHH:MI:SS AM'),
      1, 500
    )
  );

  COMMIT;
  o_hold_id := v_hold_id;
  o_replayed := 0;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_hold_seats;
/

-- 7. Procedure: sp_book_seats
-- The critical multi-table ACID + Idempotent booking transaction.
CREATE OR REPLACE PROCEDURE sp_book_seats (
  p_client_request_id IN  VARCHAR2,
  p_request_hash      IN  VARCHAR2,
  p_user_id           IN  NUMBER,
  p_event_id          IN  NUMBER,
  p_hold_id           IN  VARCHAR2,
  p_attendee_name     IN  VARCHAR2,
  p_attendee_email    IN  VARCHAR2,
  p_attendee_phone    IN  VARCHAR2,
  p_promo_code        IN  VARCHAR2,
  o_booking_id        OUT NUMBER,
  o_replayed          OUT NUMBER
) IS
  v_existing_id   bookings.booking_id%TYPE;
  v_existing_hash bookings.request_hash%TYPE;
  v_existing_user bookings.user_id%TYPE;
  v_actor_name    users.full_name%TYPE;

  v_hold          holds%ROWTYPE;
  v_subtotal      NUMBER := 0;
  v_discount      NUMBER := 0;
  v_total         NUMBER := 0;
  v_promo_id      promo_codes.promo_id%TYPE := NULL;
  v_booking_id    bookings.booking_id%TYPE;
  v_booking_ref   bookings.ref%TYPE;
  v_item_id       booking_items.item_id%TYPE;
  v_new_ver       NUMBER;
  v_ticket_count  NUMBER := 0;
  v_ticket_code   VARCHAR2(40);
  v_attempts      NUMBER;

  FUNCTION gen_ticket_code RETURN VARCHAR2 IS
    c_alpha CONSTANT VARCHAR2(32) := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_hash  VARCHAR2(64);
    v_part  VARCHAR2(4) := '';
    v_idx   NUMBER;
    v_num   NUMBER;
  BEGIN
    SELECT RAWTOHEX(STANDARD_HASH(RAWTOHEX(SYS_GUID()) || ':' || TO_CHAR(seq_ticket_salt.NEXTVAL), 'SHA256'))
      INTO v_hash
      FROM dual;
    FOR i IN 1..4 LOOP
      v_idx := MOD(TO_NUMBER(SUBSTR(v_hash, (i - 1) * 2 + 1, 2), 'XX'), 32) + 1;
      v_part := v_part || SUBSTR(c_alpha, v_idx, 1);
    END LOOP;
    v_num := 10 + MOD(TO_NUMBER(SUBSTR(v_hash, 9, 4), 'XXXX'), 90);
    RETURN 'FR-' || v_part || '-' || TO_CHAR(v_num);
  END gen_ticket_code;

BEGIN
  SELECT full_name INTO v_actor_name FROM users WHERE user_id = p_user_id;

  -- 1) Idempotency check BEFORE anything else
  BEGIN
    SELECT booking_id, request_hash, user_id
      INTO v_existing_id, v_existing_hash, v_existing_user
      FROM bookings
     WHERE client_request_id = p_client_request_id;

    IF v_existing_hash = p_request_hash AND v_existing_user = p_user_id THEN
      INSERT INTO audit_log (
        actor_id, actor_name, action, entity, entity_id, client_request_id, details
      ) VALUES (
        p_user_id, v_actor_name, 'IDEMPOTENT_REPLAY', 'BOOKING', TO_CHAR(v_existing_id),
        p_client_request_id, 'Same id, same body: returned the saved booking, nothing new written'
      );
      COMMIT;
      o_booking_id := v_existing_id;
      o_replayed := 1;
      RETURN;
    ELSE
      INSERT INTO audit_log (
        actor_id, actor_name, action, entity, entity_id, client_request_id, details
      ) VALUES (
        p_user_id, v_actor_name, 'IDEMPOTENCY_CONFLICT', 'BOOKING', TO_CHAR(v_existing_id),
        p_client_request_id, 'Same id, different body: refused (ORA-20010)'
      );
      COMMIT;
      RAISE_APPLICATION_ERROR(-20010, 'IDEMPOTENCY_CONFLICT');
    END IF;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      NULL;
  END;

  SAVEPOINT sp_book_start;

  -- Expire overdue holds first
  sp_release_expired_holds(p_event_id);

  -- 2) Lock and validate hold
  BEGIN
    SELECT * INTO v_hold FROM holds WHERE hold_id = p_hold_id FOR UPDATE;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20002, 'Your seat hold was not found. Pick your seats again.');
  END;

  IF v_hold.user_id <> p_user_id THEN
    RAISE_APPLICATION_ERROR(-20002, 'Your seat hold was not found. Pick your seats again.');
  END IF;

  IF v_hold.event_id <> p_event_id THEN
    RAISE_APPLICATION_ERROR(-20005, 'The hold is for a different event.');
  END IF;

  IF v_hold.status = 'CONVERTED' THEN
    RAISE_APPLICATION_ERROR(-20006, 'These seats were already booked with another request.');
  ELSIF v_hold.status <> 'ACTIVE' THEN
    RAISE_APPLICATION_ERROR(-20003, 'Your 10-minute hold ran out and the seats were released.');
  END IF;

  -- Compute subtotal from HOLD_ITEMS (source of truth)
  SELECT NVL(SUM(qty * unit_price), 0)
    INTO v_subtotal
    FROM hold_items
   WHERE hold_id = p_hold_id;

  -- 3) Promo code (fn_apply_promo raises -20020 on invalid)
  IF p_promo_code IS NOT NULL AND TRIM(p_promo_code) IS NOT NULL THEN
    BEGIN
      SELECT promo_id
        INTO v_promo_id
        FROM promo_codes
       WHERE UPPER(code) = UPPER(TRIM(p_promo_code))
         FOR UPDATE;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_promo_id := NULL;
    END;
    v_discount := fn_apply_promo(p_promo_code, p_event_id, v_subtotal);
  END IF;

  v_total := GREATEST(0, v_subtotal - v_discount);

  -- 4) Insert BOOKINGS (fires trg_bookings_bi)
  INSERT INTO bookings (
    ref, client_request_id, request_hash, user_id, event_id, hold_id,
    status, attendee_name, attendee_email, attendee_phone,
    subtotal, discount, total, promo_id
  ) VALUES (
    'BK-TEMP-' || SUBSTR(RAWTOHEX(SYS_GUID()), 1, 8),
    p_client_request_id,
    p_request_hash,
    p_user_id,
    p_event_id,
    p_hold_id,
    'CONFIRMED',
    TRIM(p_attendee_name),
    LOWER(TRIM(p_attendee_email)),
    TRIM(p_attendee_phone),
    v_subtotal,
    v_discount,
    v_total,
    v_promo_id
  ) RETURNING booking_id INTO v_booking_id;

  v_booking_ref := 'BK-' || LPAD(TO_CHAR(v_booking_id), 6, '0');
  UPDATE bookings SET ref = v_booking_ref WHERE booking_id = v_booking_id;

  UPDATE events
     SET seat_version = seat_version + 1
   WHERE event_id = p_event_id
   RETURNING seat_version INTO v_new_ver;

  -- 5) Insert BOOKING_ITEMS, TICKETS, and mark EVENT_SEATS as sold
  FOR r_it IN (
    SELECT hi.hold_item_id, hi.seat_id, hi.zone_id, hi.tier_id, hi.qty, hi.unit_price, s.ext_id AS seat_ext_id
      FROM hold_items hi
      LEFT JOIN seats s ON s.seat_id = hi.seat_id
     WHERE hi.hold_id = p_hold_id
     ORDER BY hi.hold_item_id
  ) LOOP
    INSERT INTO booking_items (booking_id, seat_id, zone_id, tier_id, qty, unit_price)
    VALUES (v_booking_id, r_it.seat_id, r_it.zone_id, r_it.tier_id, r_it.qty, r_it.unit_price)
    RETURNING item_id INTO v_item_id;

    FOR i IN 1..r_it.qty LOOP
      v_attempts := 0;
      LOOP
        v_attempts := v_attempts + 1;
        v_ticket_code := gen_ticket_code();
        BEGIN
          INSERT INTO tickets (
            item_id, event_id, seat_id, zone_id, ticket_code, status, holder_name
          ) VALUES (
            v_item_id, p_event_id, r_it.seat_id, r_it.zone_id, v_ticket_code, 'VALID', TRIM(p_attendee_name)
          );
          EXIT;
        EXCEPTION
          WHEN DUP_VAL_ON_INDEX THEN
            -- If collision is on ux_tickets_live_seat (double sale!), re-raise immediately;
            -- only retry if ticket_code collided.
            IF INSTR(SQLERRM, 'UX_TICKETS_LIVE_SEAT') > 0 OR v_attempts >= 5 THEN
              RAISE;
            END IF;
        END;
      END LOOP;
      v_ticket_count := v_ticket_count + 1;
    END LOOP;

    IF r_it.seat_id IS NOT NULL THEN
      UPDATE event_seats
         SET status = 'sold',
             hold_id = NULL,
             hold_until = NULL,
             version = v_new_ver
       WHERE event_id = p_event_id
         AND seat_id = r_it.seat_id;

      INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
      VALUES (p_event_id, v_new_ver, r_it.seat_ext_id, 'sold');
    END IF;
  END LOOP;

  -- 6) Mark hold CONVERTED and increment promo used_count
  UPDATE holds SET status = 'CONVERTED' WHERE hold_id = p_hold_id;

  IF v_promo_id IS NOT NULL THEN
    UPDATE promo_codes SET used_count = used_count + 1 WHERE promo_id = v_promo_id;
  END IF;

  -- 7) Audit row
  INSERT INTO audit_log (
    actor_id, actor_name, action, entity, entity_id, client_request_id, details
  ) VALUES (
    p_user_id,
    v_actor_name,
    'BOOKING_CONFIRMED',
    'BOOKING',
    TO_CHAR(v_booking_id),
    p_client_request_id,
    v_booking_ref || ': ' || TO_CHAR(v_ticket_count) || ' ticket(s), total ' || TO_CHAR(v_total / 100) || ' PKR'
  );

  COMMIT;
  o_booking_id := v_booking_id;
  o_replayed := 0;
EXCEPTION
  WHEN OTHERS THEN
    IF SQLCODE = -20010 THEN
      RAISE;
    END IF;
    ROLLBACK TO sp_book_start;
    RAISE;
END sp_book_seats;
/

-- 8. Procedure: sp_cancel_booking
-- Refuses cancellation within 48h or if any ticket is USED. Frees seats and bumps version.
CREATE OR REPLACE PROCEDURE sp_cancel_booking (
  p_booking_id IN NUMBER,
  p_user_id    IN NUMBER
) IS
  v_status    bookings.status%TYPE;
  v_event_id  bookings.event_id%TYPE;
  v_starts_at events.starts_at%TYPE;
  v_policy    events.refund_policy%TYPE;
  v_source    bookings.source%TYPE;
  v_back      NUMBER;
  v_used_cnt  NUMBER;
  v_new_ver   NUMBER;
BEGIN
  BEGIN
    SELECT b.status, b.event_id, e.starts_at, e.refund_policy, b.source
      INTO v_status, v_event_id, v_starts_at, v_policy, v_source
      FROM bookings b
      JOIN events e ON e.event_id = b.event_id
     WHERE b.booking_id = p_booking_id
       AND b.user_id = p_user_id
       FOR UPDATE OF b.status;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20007, 'That booking does not exist.');
  END;

  IF v_status = 'CANCELLED' THEN
    RAISE_APPLICATION_ERROR(-20008, 'This booking is already cancelled.');
  END IF;
  IF v_status = 'REFUNDED' THEN
    RAISE_APPLICATION_ERROR(-20008, 'This booking was refunded by the organizer.');
  END IF;
  IF v_source = 'COMP' THEN
    RAISE_APPLICATION_ERROR(-20009, 'Guest-list tickets can''t be cancelled here. Contact the organizer.');
  END IF;

  -- The event's refund policy decides the cut-off.
  IF v_policy = 'NONE' THEN
    RAISE_APPLICATION_ERROR(-20009, 'Tickets for this event are non-refundable.');
  ELSIF v_policy = '7D' AND v_starts_at - NUMTODSINTERVAL(7, 'DAY') < SYSTIMESTAMP THEN
    RAISE_APPLICATION_ERROR(-20009, 'Refunds up to 7 days before, so this booking can no longer be cancelled.');
  ELSIF v_policy = '48H' AND v_starts_at - NUMTODSINTERVAL(48, 'HOUR') < SYSTIMESTAMP THEN
    RAISE_APPLICATION_ERROR(-20009, 'Refunds up to 48 hours before, so this booking can no longer be cancelled.');
  ELSIF v_policy = 'ALWAYS' AND v_starts_at < SYSTIMESTAMP THEN
    RAISE_APPLICATION_ERROR(-20009, 'The event has started, so this booking can no longer be cancelled.');
  END IF;

  SELECT COUNT(*)
    INTO v_used_cnt
    FROM tickets t
    JOIN booking_items bi ON bi.item_id = t.item_id
   WHERE bi.booking_id = p_booking_id
     AND t.status = 'USED';

  IF v_used_cnt > 0 THEN
    RAISE_APPLICATION_ERROR(-20011, 'A ticket from this booking has already been scanned at the gate.');
  END IF;

  SELECT total - refunded_amount INTO v_back FROM bookings WHERE booking_id = p_booking_id;
  IF v_back > 0 THEN
    INSERT INTO refunds (booking_id, event_id, amount, reason, actor_id)
    VALUES (p_booking_id, v_event_id, v_back, 'Cancelled by the customer', p_user_id);
  END IF;

  -- Update status -> fires trg_bookings_au_audit
  UPDATE bookings
     SET status = 'CANCELLED',
         cancelled_at = SYSTIMESTAMP,
         refunded_amount = total
   WHERE booking_id = p_booking_id;

  UPDATE tickets
     SET status = 'CANCELLED'
   WHERE item_id IN (
     SELECT item_id FROM booking_items WHERE booking_id = p_booking_id
   );

  UPDATE events
     SET seat_version = seat_version + 1
   WHERE event_id = v_event_id
   RETURNING seat_version INTO v_new_ver;

  INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
  SELECT v_event_id, v_new_ver, s.ext_id, 'available'
    FROM booking_items bi
    JOIN seats s ON s.seat_id = bi.seat_id
   WHERE bi.booking_id = p_booking_id
     AND bi.seat_id IS NOT NULL;

  UPDATE event_seats
     SET status = 'available',
         hold_id = NULL,
         hold_until = NULL,
         version = v_new_ver
   WHERE event_id = v_event_id
     AND seat_id IN (
       SELECT seat_id FROM booking_items WHERE booking_id = p_booking_id AND seat_id IS NOT NULL
     );

  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_cancel_booking;
/

-- 9. Procedure: sp_check_in
-- Validates ticket code (plain or FRONTROW:1:<code>:<eventId>), updates VALID -> USED,
-- always logs a CHECK_INS row and AUDIT_LOG row.
CREATE OR REPLACE PROCEDURE sp_check_in (
  p_ticket_code      IN  VARCHAR2,
  p_event_id         IN  NUMBER,
  p_staff_id         IN  NUMBER,
  o_result           OUT VARCHAR2,
  o_reason           OUT VARCHAR2,
  o_ticket_id        OUT NUMBER,
  o_first_scanned_at OUT TIMESTAMP WITH TIME ZONE
) IS
  v_ev_title    events.title%TYPE;
  v_staff_name  users.full_name%TYPE;
  v_raw         VARCHAR2(200) := TRIM(p_ticket_code);
  v_code        VARCHAR2(60);
  v_qr_event_id NUMBER := NULL;
  v_parse_ok    BOOLEAN := TRUE;

  v_ticket_id   tickets.ticket_id%TYPE := NULL;
  v_t_event_id  tickets.event_id%TYPE;
  v_t_status    tickets.status%TYPE;
  v_t_used_at   tickets.used_at%TYPE;
  v_seat_label  seats.seat_label%TYPE;
  v_row_label   seats.row_label%TYPE;
  v_zone_name   zones.name%TYPE;
  v_other_title events.title%TYPE;
BEGIN
  BEGIN
    SELECT title INTO v_ev_title FROM events WHERE event_id = p_event_id;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20014, 'That event does not exist.');
  END;

  SELECT full_name INTO v_staff_name FROM users WHERE user_id = p_staff_id;

  -- Parse QR payload FRONTROW:1:<code>:<eventId> or typed code
  IF UPPER(v_raw) LIKE 'FRONTROW:%' THEN
    DECLARE
      v_ver VARCHAR2(20) := REGEXP_SUBSTR(v_raw, '[^:]+', 1, 2);
      v_c   VARCHAR2(80) := REGEXP_SUBSTR(v_raw, '[^:]+', 1, 3);
      v_eid VARCHAR2(40) := REGEXP_SUBSTR(v_raw, '[^:]+', 1, 4);
    BEGIN
      IF v_ver <> '1' OR v_c IS NULL THEN
        v_parse_ok := FALSE;
        v_code := SUBSTR(v_raw, 1, 40);
      ELSE
        v_code := UPPER(v_c);
        IF v_eid IS NOT NULL THEN
          v_qr_event_id := TO_NUMBER(v_eid);
        END IF;
      END IF;
    EXCEPTION
      WHEN VALUE_ERROR THEN
        v_parse_ok := FALSE;
        v_code := SUBSTR(v_raw, 1, 40);
    END;
  ELSE
    v_code := UPPER(REGEXP_REPLACE(v_raw, '\s+', ''));
  END IF;

  o_first_scanned_at := NULL;
  o_ticket_id := NULL;

  IF v_parse_ok THEN
    BEGIN
      SELECT t.ticket_id, t.event_id, t.status, t.used_at, s.seat_label, s.row_label, z.name
        INTO v_ticket_id, v_t_event_id, v_t_status, v_t_used_at, v_seat_label, v_row_label, v_zone_name
        FROM tickets t
        JOIN zones z ON z.zone_id = t.zone_id
        LEFT JOIN seats s ON s.seat_id = t.seat_id
       WHERE t.ticket_code = v_code
         FOR UPDATE OF t.status;
    EXCEPTION
      WHEN NO_DATA_FOUND THEN
        v_ticket_id := NULL;
    END;
  END IF;

  IF NOT v_parse_ok OR v_ticket_id IS NULL THEN
    o_result := 'REJECTED';
    o_reason := 'No ticket has this code.';
    v_ticket_id := NULL;
  ELSIF v_t_event_id <> p_event_id OR (v_qr_event_id IS NOT NULL AND v_qr_event_id <> p_event_id) THEN
    SELECT title INTO v_other_title FROM events WHERE event_id = v_t_event_id;
    o_result := 'REJECTED';
    o_reason := 'This ticket is for ' || v_other_title || '.';
    IF v_t_event_id = p_event_id THEN
      o_ticket_id := v_ticket_id;
    END IF;
  ELSIF v_t_status = 'CANCELLED' THEN
    o_result := 'REJECTED';
    o_reason := 'This ticket was cancelled.';
    o_ticket_id := v_ticket_id;
  ELSIF v_t_status = 'USED' THEN
    o_result := 'DUPLICATE';
    o_reason := 'Already let in. Check the holder''s ID.';
    o_ticket_id := v_ticket_id;
    o_first_scanned_at := v_t_used_at;
  ELSE
    UPDATE tickets
       SET status = 'USED',
           used_at = SYSTIMESTAMP
     WHERE ticket_id = v_ticket_id;

    o_result := 'ACCEPTED';
    o_ticket_id := v_ticket_id;
    IF v_seat_label IS NOT NULL THEN
      o_reason := v_zone_name || ', row ' || v_row_label || ', seat ' || v_seat_label;
    ELSE
      o_reason := v_zone_name || ' (standing)';
    END IF;
  END IF;

  INSERT INTO check_ins (
    ticket_id, ticket_code, event_id, staff_id, result, reason
  ) VALUES (
    v_ticket_id, SUBSTR(NVL(v_code, v_raw), 1, 60), p_event_id, p_staff_id, o_result, o_reason
  );

  INSERT INTO audit_log (
    actor_id, actor_name, action, entity, entity_id, client_request_id, details
  ) VALUES (
    p_staff_id, v_staff_name, 'CHECK_IN_' || o_result, 'TICKET',
    SUBSTR(NVL(v_code, v_raw), 1, 60), NULL, SUBSTR(v_ev_title || ': ' || o_reason, 1, 500)
  );

  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_check_in;
/

-- 10. DBMS_SCHEDULER Job: runs sp_release_expired_holds every 30 seconds
BEGIN
  BEGIN
    DBMS_SCHEDULER.DROP_JOB(job_name => 'JOB_RELEASE_EXPIRED_HOLDS', force => TRUE);
  EXCEPTION
    WHEN OTHERS THEN
      NULL;
  END;

  DBMS_SCHEDULER.CREATE_JOB(
    job_name        => 'JOB_RELEASE_EXPIRED_HOLDS',
    job_type        => 'PLSQL_BLOCK',
    job_action      => 'BEGIN sp_release_expired_holds; END;',
    start_date      => SYSTIMESTAMP,
    repeat_interval => 'FREQ=SECONDLY;INTERVAL=30',
    enabled         => TRUE,
    comments        => 'Releases expired 10-minute seat holds and frees seats'
  );
EXCEPTION
  WHEN OTHERS THEN
    -- Ignore if current DB user lacks CREATE JOB privilege; API also enforces expiry on read/hold.
    DBMS_OUTPUT.PUT_LINE('Scheduler job skipped: ' || SQLERRM);
END;
/

-- ============================================================================
-- Organizer side: refunds, cancelling an event, guest-list tickets, payouts
-- ============================================================================

-- 12. Function: fn_refundable_amount
-- What a customer would get back if they cancelled now (0 when the policy says no).
CREATE OR REPLACE FUNCTION fn_refundable_amount (p_booking_id IN NUMBER) RETURN NUMBER IS
  v_left   NUMBER;
  v_status bookings.status%TYPE;
  v_source bookings.source%TYPE;
  v_policy events.refund_policy%TYPE;
  v_start  events.starts_at%TYPE;
BEGIN
  SELECT b.total - b.refunded_amount, b.status, b.source, e.refund_policy, e.starts_at
    INTO v_left, v_status, v_source, v_policy, v_start
    FROM bookings b JOIN events e ON e.event_id = b.event_id
   WHERE b.booking_id = p_booking_id;
  IF v_status <> 'CONFIRMED' OR v_source = 'COMP' OR v_policy = 'NONE' THEN
    RETURN 0;
  END IF;
  IF (v_policy = '7D' AND v_start - NUMTODSINTERVAL(7, 'DAY') < SYSTIMESTAMP)
     OR (v_policy = '48H' AND v_start - NUMTODSINTERVAL(48, 'HOUR') < SYSTIMESTAMP)
     OR (v_policy = 'ALWAYS' AND v_start < SYSTIMESTAMP) THEN
    RETURN 0;
  END IF;
  RETURN v_left;
EXCEPTION
  WHEN NO_DATA_FOUND THEN
    RETURN 0;
END fn_refundable_amount;
/

-- 13. Procedure: sp_refund_booking
-- The organizer gives money back. p_full = 1 also voids the tickets, frees the seats and
-- returns the promo use; a partial refund keeps the tickets valid. Runs in the caller's
-- transaction when p_commit = 0 (sp_cancel_event refunds many bookings in one).
CREATE OR REPLACE PROCEDURE sp_refund_booking (
  p_booking_id IN NUMBER,
  p_amount     IN NUMBER,
  p_reason     IN VARCHAR2,
  p_actor_id   IN NUMBER,
  p_full       IN NUMBER,
  p_commit     IN NUMBER DEFAULT 1
) IS
  v_b        bookings%ROWTYPE;
  v_left     NUMBER;
  v_give     NUMBER;
  v_used     NUMBER;
  v_new_ver  NUMBER;
  v_actor    users.full_name%TYPE;
BEGIN
  BEGIN
    SELECT * INTO v_b FROM bookings WHERE booking_id = p_booking_id FOR UPDATE;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20007, 'That booking does not exist.');
  END;
  IF v_b.status <> 'CONFIRMED' THEN
    RAISE_APPLICATION_ERROR(-20043, 'This booking is already cancelled or refunded.');
  END IF;

  v_left := v_b.total - v_b.refunded_amount;
  IF p_amount > v_left AND v_left > 0 THEN
    RAISE_APPLICATION_ERROR(-20043, 'At most Rs ' || TO_CHAR(ROUND(v_left / 100), 'FM999G999G999') || ' is left to refund.');
  END IF;
  v_give := LEAST(GREATEST(p_amount, 0), v_left);

  IF p_full = 1 THEN
    SELECT COUNT(*) INTO v_used
      FROM tickets t JOIN booking_items bi ON bi.item_id = t.item_id
     WHERE bi.booking_id = p_booking_id AND t.status = 'USED';
    IF v_used > 0 AND p_commit = 1 THEN
      RAISE_APPLICATION_ERROR(-20044, 'A ticket from this booking was already scanned. Give a partial refund instead.');
    END IF;
    v_give := v_left;
  END IF;

  IF v_give > 0 THEN
    INSERT INTO refunds (booking_id, event_id, amount, reason, actor_id)
    VALUES (p_booking_id, v_b.event_id, v_give, SUBSTR(p_reason, 1, 200), p_actor_id);
  END IF;

  UPDATE bookings
     SET refunded_amount = refunded_amount + v_give,
         status = CASE WHEN p_full = 1 THEN 'REFUNDED' ELSE status END,
         cancelled_at = CASE WHEN p_full = 1 THEN SYSTIMESTAMP ELSE cancelled_at END
   WHERE booking_id = p_booking_id;

  IF p_full = 1 THEN
    UPDATE tickets SET status = 'CANCELLED'
     WHERE item_id IN (SELECT item_id FROM booking_items WHERE booking_id = p_booking_id)
       AND status = 'VALID';

    UPDATE events SET seat_version = seat_version + 1
     WHERE event_id = v_b.event_id
     RETURNING seat_version INTO v_new_ver;

    INSERT INTO seat_changes (event_id, version, seat_ext_id, status)
    SELECT v_b.event_id, v_new_ver, s.ext_id, 'available'
      FROM booking_items bi JOIN seats s ON s.seat_id = bi.seat_id
     WHERE bi.booking_id = p_booking_id;

    UPDATE event_seats
       SET status = 'available', hold_id = NULL, hold_until = NULL, version = v_new_ver
     WHERE event_id = v_b.event_id
       AND seat_id IN (SELECT seat_id FROM booking_items WHERE booking_id = p_booking_id AND seat_id IS NOT NULL);

    IF v_b.promo_id IS NOT NULL THEN
      UPDATE promo_codes SET used_count = GREATEST(used_count - 1, 0) WHERE promo_id = v_b.promo_id;
    END IF;
  END IF;

  SELECT full_name INTO v_actor FROM users WHERE user_id = p_actor_id;
  INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
  VALUES (
    p_actor_id, v_actor,
    CASE WHEN p_full = 1 THEN 'BOOKING_REFUNDED' ELSE 'BOOKING_PARTIAL_REFUND' END,
    'BOOKING', v_b.ref, NULL,
    SUBSTR('Rs ' || TO_CHAR(ROUND(v_give / 100), 'FM999G999G999') || ': ' || p_reason, 1, 500)
  );

  IF p_commit = 1 THEN
    COMMIT;
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    IF p_commit = 1 THEN
      ROLLBACK;
    END IF;
    RAISE;
END sp_refund_booking;
/

-- 14. Procedure: sp_cancel_event (explicit cursor over every live booking, one transaction)
-- Cancels the event, refunds every confirmed booking in full, ends live holds and tells
-- ticket holders. All or nothing: any failure rolls the whole cancellation back.
CREATE OR REPLACE PROCEDURE sp_cancel_event (
  p_event_id IN NUMBER,
  p_reason   IN VARCHAR2,
  p_actor_id IN NUMBER,
  o_bookings OUT NUMBER,
  o_refunded OUT NUMBER
) IS
  CURSOR c_live IS
    SELECT booking_id, total - refunded_amount AS left_amount
      FROM bookings
     WHERE event_id = p_event_id AND status = 'CONFIRMED'
       FOR UPDATE;
  v_status   events.status%TYPE;
  v_title    events.title%TYPE;
  v_org      events.organizer_user_id%TYPE;
  v_holders  NUMBER;
  v_actor    users.full_name%TYPE;
BEGIN
  SELECT status, title, organizer_user_id INTO v_status, v_title, v_org
    FROM events WHERE event_id = p_event_id FOR UPDATE;
  IF v_status IN ('CANCELLED', 'COMPLETED') THEN
    RAISE_APPLICATION_ERROR(-20045, 'This event is already ' || LOWER(v_status) || '.');
  END IF;

  SELECT COUNT(DISTINCT user_id) INTO v_holders
    FROM bookings WHERE event_id = p_event_id AND status = 'CONFIRMED' AND source = 'ONLINE';

  o_bookings := 0;
  o_refunded := 0;
  FOR r IN c_live LOOP
    sp_refund_booking(r.booking_id, r.left_amount, 'Event cancelled by the organizer', p_actor_id, 1, 0);
    o_bookings := o_bookings + 1;
    o_refunded := o_refunded + r.left_amount;
  END LOOP;

  UPDATE holds SET status = 'RELEASED' WHERE event_id = p_event_id AND status = 'ACTIVE';
  UPDATE event_seats SET status = 'available', hold_id = NULL, hold_until = NULL
   WHERE event_id = p_event_id AND status = 'held';

  UPDATE events
     SET status = 'CANCELLED', sales_paused = 'N', cancel_reason = SUBSTR(p_reason, 1, 300)
   WHERE event_id = p_event_id;

  INSERT INTO announcements (event_id, from_user_id, title, body, sent_to)
  VALUES (
    p_event_id, v_org, SUBSTR(v_title || ' is cancelled', 1, 80),
    SUBSTR(p_reason || CHR(10) || CHR(10) || 'Your booking has been refunded in full.', 1, 1000),
    v_holders
  );

  SELECT full_name INTO v_actor FROM users WHERE user_id = p_actor_id;
  INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
  VALUES (
    p_actor_id, v_actor, 'EVENT_CANCELLED', 'EVENT', TO_CHAR(p_event_id), NULL,
    SUBSTR(v_title || ': ' || o_bookings || ' bookings, Rs ' || TO_CHAR(ROUND(o_refunded / 100), 'FM999G999G999') || ' refunded', 1, 500)
  );
  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_cancel_event;
/

-- 15. Procedure: sp_issue_comp
-- Free guest-list tickets: takes the first free seats (or standing places) in a tier,
-- inserts a COMP booking of total 0 with its items and tickets, and marks the seats sold.
CREATE OR REPLACE PROCEDURE sp_issue_comp (
  p_event_id IN NUMBER,
  p_tier_key IN VARCHAR2,
  p_qty      IN NUMBER,
  p_name     IN VARCHAR2,
  p_email    IN VARCHAR2,
  p_note     IN VARCHAR2,
  p_actor_id IN NUMBER,
  o_booking_id OUT NUMBER
) IS
  v_tier_id  ticket_tiers.tier_id%TYPE;
  v_left     NUMBER := p_qty;
  v_new_ver  NUMBER;
  v_item_id  booking_items.item_id%TYPE;
  v_ref      bookings.ref%TYPE;
  v_actor    users.full_name%TYPE;
  v_free     NUMBER;
BEGIN
  BEGIN
    SELECT tier_id INTO v_tier_id FROM ticket_tiers WHERE event_id = p_event_id AND tier_key = p_tier_key;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20046, 'This event has no such tier.');
  END;

  UPDATE events SET seat_version = seat_version + 1
   WHERE event_id = p_event_id RETURNING seat_version INTO v_new_ver;

  INSERT INTO bookings (
    ref, client_request_id, request_hash, user_id, event_id, status, attendee_name,
    attendee_email, attendee_phone, subtotal, discount, total, source, note
  ) VALUES (
    'BK-C' || TO_CHAR(seq_hold_id.NEXTVAL), RAWTOHEX(SYS_GUID()), 'comp', p_actor_id, p_event_id,
    'CONFIRMED', p_name, LOWER(p_email), '03000000000', 0, 0, 0, 'COMP', NVL(p_note, 'Guest list')
  ) RETURNING booking_id, ref INTO o_booking_id, v_ref;

  -- Seats first, in zone/row/seat order.
  FOR r IN (
    SELECT es.seat_id, s.zone_id, s.ext_id
      FROM event_seats es JOIN seats s ON s.seat_id = es.seat_id
     WHERE es.event_id = p_event_id AND es.tier_id = v_tier_id AND es.status = 'available'
     ORDER BY s.zone_id, s.seat_id
     FETCH FIRST p_qty ROWS ONLY
  ) LOOP
    INSERT INTO booking_items (booking_id, seat_id, zone_id, tier_id, qty, unit_price)
    VALUES (o_booking_id, r.seat_id, r.zone_id, v_tier_id, 1, 0)
    RETURNING item_id INTO v_item_id;
    INSERT INTO tickets (item_id, event_id, seat_id, zone_id, ticket_code, holder_name)
    VALUES (v_item_id, p_event_id, r.seat_id, r.zone_id,
            'FR-' || SUBSTR(RAWTOHEX(SYS_GUID()), 1, 4) || '-' || TO_CHAR(MOD(seq_ticket_salt.NEXTVAL, 90) + 10), p_name);
    UPDATE event_seats SET status = 'sold', version = v_new_ver
     WHERE event_id = p_event_id AND seat_id = r.seat_id;
    INSERT INTO seat_changes (event_id, version, seat_ext_id, status) VALUES (p_event_id, v_new_ver, r.ext_id, 'sold');
    v_left := v_left - 1;
  END LOOP;

  -- Then standing zones of the tier.
  IF v_left > 0 THEN
    FOR z IN (
      SELECT z.zone_id, z.capacity FROM zones z JOIN events e ON e.venue_id = z.venue_id
       WHERE e.event_id = p_event_id AND z.is_standing = 'Y' AND z.tier = p_tier_key
    ) LOOP
      EXIT WHEN v_left = 0;
      SELECT z.capacity - NVL(SUM(bi.qty), 0) INTO v_free
        FROM booking_items bi JOIN bookings b ON b.booking_id = bi.booking_id
       WHERE bi.zone_id = z.zone_id AND b.event_id = p_event_id AND b.status = 'CONFIRMED';
      IF v_free > 0 THEN
        INSERT INTO booking_items (booking_id, seat_id, zone_id, tier_id, qty, unit_price)
        VALUES (o_booking_id, NULL, z.zone_id, v_tier_id, LEAST(v_free, v_left), 0)
        RETURNING item_id INTO v_item_id;
        FOR k IN 1 .. LEAST(v_free, v_left) LOOP
          INSERT INTO tickets (item_id, event_id, seat_id, zone_id, ticket_code, holder_name)
          VALUES (v_item_id, p_event_id, NULL, z.zone_id,
                  'FR-' || SUBSTR(RAWTOHEX(SYS_GUID()), 1, 4) || '-' || TO_CHAR(MOD(seq_ticket_salt.NEXTVAL, 90) + 10), p_name);
        END LOOP;
        v_left := v_left - LEAST(v_free, v_left);
      END IF;
    END LOOP;
  END IF;

  IF v_left > 0 THEN
    RAISE_APPLICATION_ERROR(-20046, 'Not enough free places left in that tier.');
  END IF;

  SELECT full_name INTO v_actor FROM users WHERE user_id = p_actor_id;
  INSERT INTO audit_log (actor_id, actor_name, action, entity, entity_id, client_request_id, details)
  VALUES (p_actor_id, v_actor, 'COMP_ISSUED', 'BOOKING', v_ref, NULL,
          SUBSTR(p_qty || ' guest tickets for ' || p_name, 1, 500));
  COMMIT;
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END sp_issue_comp;
/

-- 16. Function: fn_event_payout
-- Net payout in paisa: gross sales − refunds − 2.5% card processing − 5% platform fee
-- (the platform fee only when the organizer absorbs it; otherwise buyers paid it on top).
CREATE OR REPLACE FUNCTION fn_event_payout (p_event_id IN NUMBER) RETURN NUMBER IS
  v_gross  NUMBER;
  v_refund NUMBER;
  v_mode   events.fee_mode%TYPE;
  v_net    NUMBER;
BEGIN
  SELECT NVL(SUM(total), 0), NVL(SUM(refunded_amount), 0)
    INTO v_gross, v_refund
    FROM bookings
   WHERE event_id = p_event_id AND source = 'ONLINE' AND status IN ('CONFIRMED', 'REFUNDED', 'CANCELLED');
  SELECT fee_mode INTO v_mode FROM events WHERE event_id = p_event_id;
  v_net := v_gross - v_refund;
  RETURN GREATEST(0, ROUND(v_net - v_net * 0.025 - CASE WHEN v_mode = 'ABSORB' THEN v_net * 0.05 ELSE 0 END));
END fn_event_payout;
/
