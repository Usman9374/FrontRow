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
