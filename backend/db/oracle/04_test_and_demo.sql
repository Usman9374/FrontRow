-- ============================================================================
-- FrontRow Viva & Course Demonstration Scripts
-- 1) Anonymous PL/SQL test block (sp_book_seats + exception handling)
-- 2) Hierarchical CONNECT BY query (ZONES.parent_zone_id roll-up)
-- 3) EXPLAIN PLAN index comparison queries
-- ============================================================================

SET SERVEROUTPUT ON;

-- 1) Anonymous PL/SQL test block handling NO_DATA_FOUND and custom errors (-20001, -20010, -20020)
DECLARE
  v_booking_id NUMBER;
  v_replayed   NUMBER;

  e_seat_taken EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_seat_taken, -20001);

  e_idempotency EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_idempotency, -20010);

  e_bad_promo EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_bad_promo, -20020);
BEGIN
  -- Test A: Invalid promo triggers -20020
  BEGIN
    DBMS_OUTPUT.PUT_LINE('--- Test A: fn_apply_promo with expired code SUMMER20 ---');
    DECLARE
      v_disc NUMBER;
    BEGIN
      v_disc := fn_apply_promo('SUMMER20', 101, 100000);
    END;
  EXCEPTION
    WHEN e_bad_promo THEN
      DBMS_OUTPUT.PUT_LINE('Caught -20020 (PROMO_INVALID): ' || SQLERRM);
  END;

  -- Test B: Calling sp_book_seats with missing hold triggers -20002 / NO_DATA_FOUND
  BEGIN
    DBMS_OUTPUT.PUT_LINE('--- Test B: sp_book_seats with nonexistent hold ---');
    sp_book_seats(
      p_client_request_id => '00000000-0000-4000-8000-000000000001',
      p_request_hash      => 'test_hash',
      p_user_id           => 1,
      p_event_id          => 101,
      p_hold_id           => 'H-DOESNOTEXIST',
      p_attendee_name     => 'Ayesha Khan',
      p_attendee_email    => 'customer@frontrow.test',
      p_attendee_phone    => '03001234567',
      p_promo_code        => NULL,
      o_booking_id        => v_booking_id,
      o_replayed          => v_replayed
    );
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      DBMS_OUTPUT.PUT_LINE('Caught NO_DATA_FOUND');
    WHEN e_seat_taken THEN
      DBMS_OUTPUT.PUT_LINE('Caught -20001 (SEAT_TAKEN): ' || SQLERRM);
    WHEN e_idempotency THEN
      DBMS_OUTPUT.PUT_LINE('Caught -20010 (IDEMPOTENCY_CONFLICT): ' || SQLERRM);
    WHEN OTHERS THEN
      DBMS_OUTPUT.PUT_LINE('Caught expected error (' || SQLCODE || '): ' || SQLERRM);
  END;
END;
/

-- 2) Hierarchical Query (CONNECT BY) over ZONES.parent_zone_id
SELECT
  z.venue_id,
  LEVEL AS depth,
  LPAD(' ', (LEVEL - 1) * 2) || z.name AS hierarchy_name,
  SYS_CONNECT_BY_PATH(z.ext_id, ' / ') AS path_ids,
  z.tier,
  z.capacity
FROM zones z
WHERE z.venue_id = 1
START WITH z.parent_zone_id IS NULL
CONNECT BY PRIOR z.zone_id = z.parent_zone_id
ORDER SIBLINGS BY z.zone_id;

-- 3) Index & Execution Plan Demonstration
EXPLAIN PLAN FOR
SELECT seat_id, status
  FROM event_seats
 WHERE event_id = 101
   AND status <> 'available';
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

EXPLAIN PLAN FOR
SELECT booking_id, ref, total, created_at
  FROM bookings
 WHERE user_id = 1
 ORDER BY created_at DESC;
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);

EXPLAIN PLAN FOR
SELECT audit_id, action, details, created_at
  FROM audit_log
 WHERE client_request_id LIKE '6f1c%';
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY);
