-- ============================================================================
-- FrontRow Oracle Views
-- ============================================================================

-- 1. Public event listing view with price range, capacity, and live seats_left
CREATE OR REPLACE VIEW v_event_listing AS
SELECT
  e.event_id,
  e.organizer_user_id,
  e.venue_id,
  e.title,
  e.subtitle,
  e.category,
  e.description,
  v.name AS venue_name,
  v.kind AS venue_kind,
  v.city,
  e.starts_at,
  e.ends_at,
  e.sale_start,
  e.sale_end,
  e.max_per_order,
  e.status,
  e.poster_hue,
  e.poster_url,
  e.reject_reason,
  e.seat_version,
  e.created_at,
  e.event_type,
  e.age_limit,
  e.doors_at,
  e.refund_policy,
  e.fee_mode,
  e.early_bird_end,
  e.early_bird_pct,
  e.sales_paused,
  e.cancel_reason,
  e.online_url,
  e.details_json,
  v.address AS venue_address,
  v.facilities AS venue_facilities,
  v.gates AS venue_gates,
  v.transport AS venue_transport,
  NVL(tp.price_from, 0) AS price_from,
  NVL(tp.price_to, 0)   AS price_to,
  NVL(zc.total_capacity, 0) AS capacity,
  GREATEST(
    0,
    NVL(zc.total_capacity, 0)
    - NVL(sc.non_avail_seats, 0)
    - NVL(sb.standing_booked, 0)
    - NVL(sh.standing_held, 0)
  ) AS seats_left
FROM events e
JOIN venues v ON v.venue_id = e.venue_id
LEFT JOIN (
  SELECT event_id, MIN(price) AS price_from, MAX(price) AS price_to
  FROM ticket_tiers
  GROUP BY event_id
) tp ON tp.event_id = e.event_id
LEFT JOIN (
  SELECT venue_id, SUM(capacity) AS total_capacity
  FROM zones
  GROUP BY venue_id
) zc ON zc.venue_id = e.venue_id
LEFT JOIN (
  SELECT event_id, COUNT(*) AS non_avail_seats
  FROM event_seats
  WHERE status <> 'available'
  GROUP BY event_id
) sc ON sc.event_id = e.event_id
LEFT JOIN (
  SELECT b.event_id, SUM(bi.qty) AS standing_booked
  FROM bookings b
  JOIN booking_items bi ON bi.booking_id = b.booking_id
  WHERE b.status = 'CONFIRMED'
    AND bi.seat_id IS NULL
  GROUP BY b.event_id
) sb ON sb.event_id = e.event_id
LEFT JOIN (
  SELECT h.event_id, SUM(hi.qty) AS standing_held
  FROM holds h
  JOIN hold_items hi ON hi.hold_id = h.hold_id
  WHERE h.status = 'ACTIVE'
    AND h.hold_until > SYSTIMESTAMP
    AND hi.seat_id IS NULL
  GROUP BY h.event_id
) sh ON sh.event_id = e.event_id;

-- 2. Daily confirmed sales per booking (Pakistan calendar day yyyy-mm-dd)
CREATE OR REPLACE VIEW v_daily_sales AS
SELECT
  b.booking_id,
  b.event_id,
  e.organizer_user_id,
  e.title AS event_title,
  TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS booking_day,
  b.total
FROM bookings b
JOIN events e ON e.event_id = b.event_id
WHERE b.status = 'CONFIRMED';

-- 3. Daily ticket counts across all confirmed bookings (Pakistan time)
CREATE OR REPLACE VIEW v_daily_tickets AS
SELECT
  TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS day,
  NVL(SUM(bi.qty), 0) AS tickets
FROM bookings b
JOIN booking_items bi ON bi.booking_id = b.booking_id
WHERE b.status = 'CONFIRMED'
GROUP BY TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD');

-- 4. Daily ticket counts grouped by event (Pakistan time)
CREATE OR REPLACE VIEW v_daily_tickets_by_event AS
SELECT
  b.event_id,
  e.organizer_user_id,
  e.title AS event_title,
  TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD') AS day,
  NVL(SUM(bi.qty), 0) AS tickets
FROM bookings b
JOIN events e ON e.event_id = b.event_id
JOIN booking_items bi ON bi.booking_id = b.booking_id
WHERE b.status = 'CONFIRMED'
GROUP BY
  b.event_id,
  e.organizer_user_id,
  e.title,
  TO_CHAR(CAST(b.created_at AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD');

-- Payout per event: gross, refunds, fees and net (see fn_event_payout), paid 3 days after.
CREATE OR REPLACE VIEW v_event_payouts AS
SELECT
  e.event_id,
  e.organizer_user_id,
  e.title,
  e.starts_at,
  e.ends_at,
  e.status AS event_status,
  e.fee_mode,
  NVL(s.tickets, 0) AS tickets,
  NVL(s.gross, 0) AS gross,
  NVL(s.refunds, 0) AS refunds,
  ROUND((NVL(s.gross, 0) - NVL(s.refunds, 0)) * 0.025) AS processing_fee,
  CASE WHEN e.fee_mode = 'ABSORB' THEN ROUND((NVL(s.gross, 0) - NVL(s.refunds, 0)) * 0.05) ELSE 0 END AS platform_fee,
  fn_event_payout(e.event_id) AS net,
  CASE
    WHEN e.status = 'CANCELLED' OR NVL(s.gross, 0) - NVL(s.refunds, 0) <= 0 THEN 'NONE'
    WHEN e.status = 'COMPLETED' OR e.ends_at + INTERVAL '3' DAY < SYSTIMESTAMP THEN 'PAID'
    ELSE 'SCHEDULED'
  END AS payout_status,
  e.ends_at + INTERVAL '3' DAY AS pay_date
FROM events e
LEFT JOIN (
  SELECT b.event_id,
         SUM(CASE WHEN b.status = 'CONFIRMED' THEN (SELECT SUM(bi.qty) FROM booking_items bi WHERE bi.booking_id = b.booking_id) ELSE 0 END) AS tickets,
         SUM(b.total) AS gross,
         SUM(b.refunded_amount) AS refunds
    FROM bookings b
   WHERE b.source = 'ONLINE'
   GROUP BY b.event_id
) s ON s.event_id = e.event_id
WHERE e.status IN ('PUBLISHED', 'COMPLETED', 'CANCELLED');

-- One row per organizer for the admin console and public organizer pages.
CREATE OR REPLACE VIEW v_organizer_summary AS
SELECT
  o.user_id,
  o.org_name,
  o.org_type,
  o.city,
  o.created_at,
  COUNT(DISTINCT CASE WHEN e.status IN ('PUBLISHED', 'COMPLETED') THEN e.event_id END) AS events_hosted,
  NVL(SUM(CASE WHEN b.status = 'CONFIRMED' AND b.source = 'ONLINE' THEN b.total - b.refunded_amount END), 0) AS revenue
FROM organizers o
LEFT JOIN events e ON e.organizer_user_id = o.user_id
LEFT JOIN bookings b ON b.event_id = e.event_id
GROUP BY o.user_id, o.org_name, o.org_type, o.city, o.created_at;
