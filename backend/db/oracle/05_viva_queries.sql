-- ============================================================================
-- FrontRow Viva Presentation Worksheet (Run in Oracle SQL Developer / Database Actions)
-- Highlight any query below and press Ctrl+Enter to show live data to your teacher.
-- ============================================================================

-- 1. Show all 20 tables created in this schema
SELECT table_name, num_rows
  FROM user_tables
 ORDER BY table_name;

-- 2. Show all Views, Procedures, Functions, Triggers, and Indexes
SELECT object_type, object_name, status
  FROM user_objects
 WHERE object_type IN ('TABLE', 'VIEW', 'PROCEDURE', 'FUNCTION', 'TRIGGER', 'INDEX')
 ORDER BY object_type, object_name;

-- 3. Show key Constraints (PK, FK, UNIQUE, CHECK) including 3NF & business rules
SELECT table_name, constraint_name, constraint_type, search_condition
  FROM user_constraints
 WHERE constraint_name NOT LIKE 'SYS_%'
 ORDER BY table_name, constraint_type, constraint_name;

-- 4. Show the live-seat function-based unique index (last defence against double-booking)
SELECT index_name, table_name, uniqueness, status
  FROM user_indexes
 WHERE index_name = 'UX_TICKETS_LIVE_SEAT';

-- 5. Quick row counts across core tables
SELECT 'USERS'         AS tbl, COUNT(*) AS cnt FROM users UNION ALL
SELECT 'VENUES',               COUNT(*) FROM venues UNION ALL
SELECT 'ZONES',                COUNT(*) FROM zones UNION ALL
SELECT 'SEATS',                COUNT(*) FROM seats UNION ALL
SELECT 'EVENTS',               COUNT(*) FROM events UNION ALL
SELECT 'TICKET_TIERS',         COUNT(*) FROM ticket_tiers UNION ALL
SELECT 'EVENT_SEATS',          COUNT(*) FROM event_seats UNION ALL
SELECT 'HOLDS',                COUNT(*) FROM holds UNION ALL
SELECT 'BOOKINGS',             COUNT(*) FROM bookings UNION ALL
SELECT 'BOOKING_ITEMS',        COUNT(*) FROM booking_items UNION ALL
SELECT 'TICKETS',              COUNT(*) FROM tickets UNION ALL
SELECT 'PROMO_CODES',          COUNT(*) FROM promo_codes UNION ALL
SELECT 'CHECK_INS',            COUNT(*) FROM check_ins UNION ALL
SELECT 'AUDIT_LOG',            COUNT(*) FROM audit_log;

-- 6. Sample data from key tables
SELECT u.user_id, u.full_name, u.email, r.role_name, u.status
  FROM users u JOIN roles r ON r.role_id = u.role_id
 ORDER BY u.user_id;

SELECT event_id, title, category, city, status, price_from / 100 AS min_pkr, seats_left, capacity
  FROM v_event_listing
 ORDER BY event_id;

SELECT booking_id, ref, status, attendee_name, subtotal / 100 AS sub_pkr,
       discount / 100 AS disc_pkr, total / 100 AS total_pkr, client_request_id, created_at
  FROM bookings
 ORDER BY booking_id DESC
 FETCH NEXT 15 ROWS ONLY;

SELECT audit_id, actor_name, action, entity, entity_id, client_request_id, details, created_at
  FROM audit_log
 ORDER BY audit_id DESC
 FETCH NEXT 20 ROWS ONLY;

-- 7. Hierarchical Query (CONNECT BY) over ZONES.parent_zone_id
SELECT z.venue_id,
       LEVEL AS tier_depth,
       LPAD(' ', (LEVEL - 1) * 3) || z.name AS zone_tree,
       SYS_CONNECT_BY_PATH(z.ext_id, ' -> ') AS path_ids,
       z.tier,
       z.capacity
  FROM zones z
 WHERE z.venue_id = 1
 START WITH z.parent_zone_id IS NULL
CONNECT BY PRIOR z.zone_id = z.parent_zone_id
 ORDER SIBLINGS BY z.zone_id;

-- 8. Analytics Report 1: Running Total (SUM OVER)
SELECT event_id, booking_day, SUM(total) AS revenue_paisa,
       SUM(SUM(total)) OVER (PARTITION BY event_id ORDER BY booking_day) AS running_revenue
  FROM v_daily_sales
 WHERE event_id = 101
 GROUP BY event_id, booking_day
 ORDER BY booking_day;

-- 9. Analytics Report 2: 7-Day Moving Average (ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)
SELECT day, tickets,
       ROUND(AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 1) AS moving_avg_7
  FROM v_daily_tickets
 ORDER BY day DESC
 FETCH NEXT 30 ROWS ONLY;

-- 10. Analytics Report 3: Tier Revenue Ranking (RANK OVER)
SELECT event_id, tier_key, SUM(qty * unit_price) AS tier_revenue,
       RANK() OVER (PARTITION BY event_id ORDER BY SUM(qty * unit_price) DESC) AS rnk
  FROM booking_items
  JOIN ticket_tiers USING (tier_id)
 WHERE event_id = 101
 GROUP BY event_id, tier_key;

-- 11. Analytics Report 4: Day-over-Day Trend (LAG OVER)
SELECT event_id, day, tickets,
       NVL(LAG(tickets) OVER (PARTITION BY event_id ORDER BY day), 0) AS prev_tickets,
       tickets - NVL(LAG(tickets) OVER (PARTITION BY event_id ORDER BY day), 0) AS delta
  FROM v_daily_tickets_by_event
 WHERE event_id = 101
 ORDER BY day;

-- ============================================================================
-- Organizer side
-- ============================================================================

-- 12. Payout per event for one organizer (view over fn_event_payout)
SELECT title, tickets, gross, refunds, processing_fee, platform_fee, net, payout_status, pay_date
  FROM v_event_payouts
 WHERE organizer_user_id = 15
 ORDER BY starts_at DESC;

-- 13. Refunds by reason, with who gave them
SELECT r.reason, COUNT(*) AS refunds, SUM(r.amount) AS paisa, MAX(u.full_name) KEEP (DENSE_RANK LAST ORDER BY r.created_at) AS last_by
  FROM refunds r JOIN users u ON u.user_id = r.actor_id
 GROUP BY r.reason
 ORDER BY paisa DESC;

-- 14. Tier caps: how full each capped tier is (sold + live holds vs cap)
SELECT e.title, tt.name, tt.qty_cap,
       NVL(SUM(CASE WHEN b.status = 'CONFIRMED' THEN bi.qty END), 0) AS sold,
       ROUND(100 * NVL(SUM(CASE WHEN b.status = 'CONFIRMED' THEN bi.qty END), 0) / tt.qty_cap, 1) AS pct_of_cap
  FROM ticket_tiers tt
  JOIN events e ON e.event_id = tt.event_id
  LEFT JOIN booking_items bi ON bi.tier_id = tt.tier_id
  LEFT JOIN bookings b ON b.booking_id = bi.booking_id
 WHERE tt.qty_cap IS NOT NULL
 GROUP BY e.title, tt.name, tt.qty_cap;

-- 15. Organizers ranked by net revenue (RANK OVER the summary view)
SELECT org_name, org_type, events_hosted, revenue,
       RANK() OVER (ORDER BY revenue DESC) AS rnk
  FROM v_organizer_summary;

-- 16. A refundable amount, the way the customer's Cancel button sees it
SELECT booking_id, ref, total, refunded_amount, fn_refundable_amount(booking_id) AS refundable_now
  FROM bookings
 WHERE event_id = 101 AND status = 'CONFIRMED'
 FETCH FIRST 5 ROWS ONLY;

-- 17. Cancel an event in one transaction (every booking refunded, ticket holders told)
-- VARIABLE n NUMBER; VARIABLE amt NUMBER;
-- EXEC sp_cancel_event(109, 'Heavy rain is forecast and the ground is waterlogged.', 2, :n, :amt);
-- PRINT n amt;

