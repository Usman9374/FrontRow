# Backend handoff (draft)

This is a starting point for the Oracle, MongoDB and API side. The frontend is built against a mock that follows these rules, so the closer the real backend matches this, the less we have to change later. Anything here can be changed. Just update this file when you do, so the frontend mock can follow.

Status: **draft**. It gets finalised in roadmap phase 6.

---

## Tables (Oracle)

Prices are stored in paisa (`NUMBER(12)`) to avoid rounding issues. Every table has a surrogate `*_ID` identity PK unless noted. Timestamps are `TIMESTAMP` defaulting to `SYSTIMESTAMP`.

| # | Table | Key columns | Constraints worth showing |
|---|---|---|---|
| 1 | `ROLES` | role_id, role_name | UNIQUE(role_name), CHECK role_name IN ('CUSTOMER','ORGANIZER','STAFF','ADMIN') |
| 2 | `USERS` | user_id, role_id FK, full_name, email, password_hash, phone, status, created_at | UNIQUE(email), NOT NULL password_hash, CHECK status IN ('ACTIVE','DISABLED') |
| 3 | `ORGANIZERS` | organizer_id, user_id FK, org_name, approved | UNIQUE(user_id), CHECK approved IN ('Y','N') |
| 4 | `VENUES` | venue_id, name, kind, city, address, width, height | CHECK kind IN ('STADIUM','ARENA','THEATRE','GROUND','HALL') |
| 5 | `ZONES` | zone_id, venue_id FK, **parent_zone_id FK (self)**, name, tier, path_data CLOB, is_standing, capacity, level_no | CHECK is_standing IN ('Y','N'), CHECK capacity > 0 |
| 6 | `SEATS` | seat_id, zone_id FK, row_label, col_no, seat_label, x, y, is_accessible | UNIQUE(zone_id, row_label, col_no) |
| 7 | `EVENTS` | event_id, organizer_id FK, venue_id FK, title, category, description, starts_at, ends_at, sale_start, sale_end, max_per_order, status, poster_url | CHECK ends_at > starts_at, CHECK status IN ('DRAFT','PENDING','PUBLISHED','CANCELLED','COMPLETED') |
| 8 | `TICKET_TIERS` | tier_id, event_id FK, tier_key, name, price, quota | UNIQUE(event_id, tier_key), CHECK price >= 0 |
| 9 | `EVENT_SEATS` | event_id FK, seat_id FK, tier_id FK, status, hold_request_id, hold_until, version | **PK(event_id, seat_id)**, CHECK status IN ('AVAILABLE','HELD','SOLD','BLOCKED') |
| 10 | `BOOKINGS` | booking_id, **client_request_id**, request_hash, user_id FK, event_id FK, status, subtotal, discount, total, promo_id FK, reserved_until, created_at | **UNIQUE(client_request_id)**, CHECK status IN ('RESERVED','CONFIRMED','CANCELLED','EXPIRED'), CHECK total >= 0 |
| 11 | `BOOKING_ITEMS` | item_id, booking_id FK, event_id, seat_id (null for standing), zone_id FK, tier_id FK, qty, unit_price | CHECK qty > 0 |
| 12 | `TICKETS` | ticket_id, item_id FK, event_id, seat_id, ticket_code, status, issued_at, used_at | UNIQUE(ticket_code), **UNIQUE(event_id, seat_id)** (no double sale even if everything else fails), CHECK status IN ('VALID','USED','CANCELLED') |
| 13 | `PROMO_CODES` | promo_id, event_id FK (null = all events), code, kind, amount, usage_limit, used_count, valid_from, valid_to | UNIQUE(code), CHECK kind IN ('PERCENT','FIXED'), CHECK used_count <= usage_limit |
| 14 | `CHECK_INS` | checkin_id, ticket_id FK, staff_id FK, result, scanned_at | CHECK result IN ('ACCEPTED','DUPLICATE','REJECTED') |
| 15 | `AUDIT_LOG` | audit_id, actor_id, action, entity, entity_id, client_request_id, details, created_at | NOT NULL action |
| 16 | `FAVOURITES` | user_id FK, event_id FK, created_at | **PK(user_id, event_id)** (saving twice is a no-op) |

3NF notes:
- Tier price lives in `TICKET_TIERS`, not on every seat.
- A seat's per-event state lives in `EVENT_SEATS`, not in `SEATS`, because the same venue hosts many events.
- Booking totals are kept on the booking for audit, but item lines are the source of truth.

**Hierarchical query (recursion requirement):** `ZONES.parent_zone_id` lets a stand contain blocks. For example, "North Stand → Lower → Block N3". Use `CONNECT BY PRIOR zone_id = parent_zone_id` or a recursive `WITH` to roll capacity and sales up the tree.

## Suggested PL/SQL

| Kind | Name | What it does |
|---|---|---|
| procedure | `sp_hold_seats(p_event_id, p_seat_ids, p_request_id, p_user_id, o_hold_until)` | Locks the requested `EVENT_SEATS` rows `FOR UPDATE NOWAIT`. If any seat isn't AVAILABLE (or is HELD with an expired `hold_until`), it raises a custom error. Otherwise it sets HELD + hold_until = now + 10 min. Calling it again with the same `p_request_id` returns the existing hold. |
| procedure | **`sp_book_seats(p_client_request_id, p_request_hash, p_user_id, p_event_id, p_items, p_promo_code, o_booking_id, o_status)`** | **The critical multi-table transaction.** 1) Look up `client_request_id`: found with the same hash → return the saved booking; found with a different hash → `RAISE_APPLICATION_ERROR(-20010, 'IDEMPOTENCY_CONFLICT')`. 2) Validate the seats are held by this request. 3) Insert `BOOKINGS`, `BOOKING_ITEMS` and `TICKETS`, mark seats SOLD and bump the promo `used_count`. 4) COMMIT. Any error → ROLLBACK to a savepoint, with nothing left behind and no success audit row. |
| procedure | `sp_cancel_booking(p_booking_id, p_user_id)` | Cancels the booking, frees the seats and cancels the tickets. |
| procedure | `sp_check_in(p_ticket_code, p_staff_id, o_result)` | Returns ACCEPTED / DUPLICATE / REJECTED and records a `CHECK_INS` row. |
| function | `fn_apply_promo(p_code, p_event_id, p_subtotal) RETURN NUMBER` | Validates the code (NULL/expired/used up → 0 or an error) and returns the discount. |
| function | `fn_occupancy_pct(p_event_id) RETURN NUMBER` | Sold ÷ sellable. Can also classify the result: 'SELLING FAST' / 'FILLING' / 'OPEN'. |
| trigger | `trg_bookings_bi` (BEFORE INSERT) | Rejects bookings for events that aren't PUBLISHED or are outside the sale window. |
| trigger | `trg_bookings_au_audit` (AFTER INSERT/UPDATE) | Writes an `AUDIT_LOG` row on CONFIRMED / CANCELLED. |
| cursor demo | inside `sp_release_expired_holds` | Explicit cursor over expired holds, releasing each one. |
| anonymous block | test script | A nested block that calls `sp_book_seats` and handles `NO_DATA_FOUND` + the custom errors. |

Analytics (the frontend shows these on `/studio/reports`; days are local `yyyy-mm-dd`, money in paisa). Each report's rows:
1. Running total `running-total`: `SUM(total) OVER (PARTITION BY event_id ORDER BY booking_day)` → `{ eventId, eventTitle, day, revenue, runningRevenue }`
2. Moving window `moving-avg`: `AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)` → `{ day, tickets, movingAvg7 }` (across the caller's events, last `days` days)
3. Ranking `tier-rank`: `RANK() OVER (PARTITION BY event_id ORDER BY tier_revenue DESC)` → `{ eventId, eventTitle, tierKey, tierName, revenue, tickets, rnk }`
4. Trend `trend`: `tickets - LAG(tickets) OVER (PARTITION BY event_id ORDER BY day)` → `{ eventId, eventTitle, day, tickets, prevTickets, delta, direction: 'UP' | 'DOWN' | 'FLAT' }`

The mock has no real sales history behind the seeded seat maps, so `frontend/src/mocks/analytics.ts` makes one up deterministically (every sold seat belongs to a synthetic booking on some day of the sale window) and adds real bookings on top.

Indexes worth trying for the plan comparison:
- `EVENT_SEATS(event_id, status)` for availability lookups.
- `BOOKINGS(user_id, created_at)` for booking history.
- `EVENTS(category, starts_at)` for discover filters.

## MongoDB

Collection `reviews` (20+ seed documents):
```json
{ "_id": "...", "eventId": 12, "userId": 7, "userName": "Ayesha K.", "ticketCode": "FR-8K2P-91",
  "rating": 4, "title": "Great view from the pavilion", "body": "...", "tags": ["view","sound"],
  "createdAt": "2026-11-02T18:20:00Z" }
```
Website: create + read via the API. The mongosh demo covers insertOne/insertMany, find, updateOne and deleteOne.

---

## API contract

Base URL `/api`. JSON only. Auth via an httpOnly cookie or a Bearer token (backend's choice; the frontend handles either). Error shape is always:
```json
{ "error": { "code": "SEAT_TAKEN", "message": "Seat B-14 was just taken.", "field": null } }
```

| Method | Path | Role | Calls | Notes |
|---|---|---|---|---|
| POST | `/auth/login` | public | — | bcrypt/argon2 compare, returns `{ user, token? }` |
| POST | `/auth/register` | public | — | creates a CUSTOMER |
| GET | `/auth/me` | any | — | |
| GET | `/events` | public | view `v_event_listing` | query: `q, category, city, from, to, minPrice, maxPrice, sort, page, pageSize`. `from`/`to` are `yyyy-mm-dd`, inclusive. Prices are paisa; an event matches when any tier is inside the range (`price_to >= minPrice AND price_from <= maxPrice`). Returns `{ items, total, page, pageSize }`. |
| GET | `/events/:id` | public | | includes tiers + price range. Also answers for `COMPLETED` events (their page shows reviews); drafts stay 404 |
| GET | `/cities` | public | `SELECT DISTINCT city` over published events | `{ items: string[] }`, for the discover filter |
| GET | `/events/:id/layout` | public | hierarchical query VENUES → ZONES → SEATS | `VenueLayout` (see ROADMAP §3 and `api/schemas.ts`), cache it per venue. Published and completed events |
| GET | `/events/:id/seat-status` | public | `EVENT_SEATS` | `{ version, full, seats: { [seatId]: status }, zones: { [zoneId]: { left, capacity } } }`. No `since`: full snapshot listing only non-available seats. `?since=v`: only seats changed after version `v` (`full: false`, freed seats come back as `available`); if `v` is too old, send a full snapshot. The client polls every 3s. |
| POST | `/holds` | customer (admin for the Retry Lab) | `sp_hold_seats` | body `{ eventId, seatIds[], standing:[{zoneId, qty}], requestId }` → `Hold` (below), 201. Same `requestId` again → the same hold, 200. Any seat not free → 409 `SEAT_TAKEN` (message names the seats). More than 6 → 422 `MAX_PER_ORDER`. Holds last 10 minutes |
| GET | `/holds/:id` | owner | | `Hold`. `status` is `ACTIVE`, `RELEASED`, `EXPIRED` or `CONVERTED` (booked) |
| DELETE | `/holds/:id` | owner | | release early, returns the `Hold` |
| POST | `/promo/validate` | customer | `fn_apply_promo` | `{ code, eventId, subtotal }` → `{ code, kind, amount, discount }`. Bad code → 422 `PROMO_INVALID` with `field: "promoCode"` (not found / not for this event / expired / used up) |
| POST | `/bookings` | customer (admin for the Retry Lab) | **`sp_book_seats`** | See "Booking request" below. 201 new, 200 replay (`replayed: true`), 409 `IDEMPOTENCY_CONFLICT`, 409 `HOLD_EXPIRED`, 404 `HOLD_NOT_FOUND`, 402 `PAYMENT_DECLINED` (rolled back, hold released), 422 `VALIDATION` / `PROMO_INVALID` with `field` |
| GET | `/me/bookings` | customer | `BOOKINGS` by user, newest first | `{ items: Booking[] }` |
| GET | `/me/favourites` | customer | `FAVOURITES` | `{ ids: number[], items: Event[] }` (published events only, soonest first) |
| PUT / DELETE | `/me/favourites/:eventId` | customer | `FAVOURITES` | save / unsave, idempotent; returns the same shape as GET. 401 signed out, 403 other roles, 404 unknown event |
| POST | `/bookings/:id/cancel` | owner | `sp_cancel_booking` | returns the `Booking`. Allowed until 48 h before the event and while no ticket is USED, else 422 `CANCEL_NOT_ALLOWED`; already cancelled → 409. Frees the seats, tickets become CANCELLED |
| GET | `/me/tickets` | customer | | `{ items: Ticket[] }`, soonest event first |
| GET | `/tickets/:code` | owner, staff, admin | | `Ticket` |
| GET | `/events/:id/reviews` | public | **MongoDB** `find({eventId}).sort({createdAt:-1})` | `{ items: Review[], count, average, breakdown: [n1..n5], canReview, reason }`. `canReview`/`reason` depend on the caller's token |
| POST | `/events/:id/reviews` | customer who attended | **MongoDB** `insertOne` | body `{ rating 1–5, title 3–80, body 10–1000, tags[≤5] }` → `Review`, 201. Allowed with a USED ticket, or a VALID one once the event has started; one review per user per event (409 `REVIEW_NOT_ALLOWED`) |
| GET | `/studio/stats` | organizer, admin | views over `BOOKINGS`, `EVENT_SEATS`, `CHECK_INS` | query `days` (7–90, default 30) → `{ days, stats: { ticketsSold, revenue, occupancyPct, checkIns }, daily: [{ day, tickets, revenue }], upcoming: StudioEvent[] }`. Each stat is `{ value, changePct }` against the previous `days` (`changePct` null when there's nothing to compare; occupancy change is in percentage points). Organizers see their own events, admins everyone's |
| GET | `/studio/reports/:type` | organizer, admin | the analytics SQL (below) | `type` is `running-total`, `moving-avg`, `tier-rank` or `trend`; query `eventId?`, `days?`. Returns `{ type, sql, rows }`, rows shaped as listed under "Analytics" |
| GET | `/studio/venues` | organizer, admin | `VENUES` + capacity | `{ items: [{ id, name, kind, city, capacity, tierKeys[] }] }` |
| GET | `/studio/venues/:id/layout` | organizer, admin | hierarchical query | `VenueLayout`, for the form preview and the approval queue |
| GET | `/studio/events` | organizer, admin | `EVENTS` | query `q`, `status` (`DRAFT`, `PENDING`, `PUBLISHED`, `COMPLETED`, or `REJECTED` = a draft with a reject reason) → `{ items: StudioEvent[] }` |
| GET | `/studio/events/:id` | owner, admin | | `StudioEvent` |
| POST | `/studio/events` | organizer, admin | INSERT `EVENTS`, `TICKET_TIERS` (and `VENUES → ZONES → SEATS` for a custom venue) | body `EventFormBody` (below) → `StudioEvent` (status `DRAFT`), 201. 422 `VALIDATION` with `field`: everything in the schema, plus a duplicate title for the same organizer (`title`), an unknown venue (`venue.venueId`), a custom layout outside 10–80,000 people (`venue`) or a tier of the venue without a price (`tiers`) |
| PUT | `/studio/events/:id` | owner, admin | UPDATE | same body and rules. Once `PUBLISHED`, the venue and tier list are fixed (only prices change). `COMPLETED`/`CANCELLED` → 422 `EVENT_LOCKED` |
| POST | `/studio/events/:id/submit` | owner, admin | | `DRAFT` → `PENDING` (clears the reject reason). Not a draft → 409 `BAD_STATUS`; start in the past → 422 |
| GET | `/studio/events/:id/bookings` | owner, admin | `BOOKINGS` ⨝ `BOOKING_ITEMS` | query `q, status, tier, page, pageSize (≤ 20000, the CSV export asks for all)` → `{ items: AttendeeRow[], total, page, pageSize, summary: { bookings, tickets, revenue, checkedIn } }`. One row per booking per tier: `{ ref, name, email, tierKey, tierName, qty, total, status, checkedIn, createdAt, synthetic }` (`synthetic` is mock-only) |
| GET | `/gate/events` | staff, admin | published events from 12 h ago onwards | `{ items: [{ id, title, subtitle, category, startsAt, venueName, city, posterHue, tickets, checkedIn }] }` |
| POST | `/gate/scan` | staff, admin | **`sp_check_in`** | body `{ ticketCode, eventId }`. `ticketCode` is a typed code (any case) or the QR payload `FRONTROW:1:<code>:<eventId>`. → `{ result, reason, ticket \| null, scannedAt, firstScannedAt }`. Unknown code, another event's ticket or a cancelled one → `REJECTED`; already used → `DUPLICATE` (with `firstScannedAt`); valid → marked `USED`, `ACCEPTED`. Every scan inserts a `CHECK_INS` row |
| GET | `/gate/scans` | staff, admin | `CHECK_INS` | query `eventId` → last 20: `{ items: [{ id, ticketCode, result, reason, holderName, seat, tierKey, staffName, scannedAt }] }` |
| GET | `/admin/stats` | admin | views | `{ usersByRole, disabledUsers, events: { draft, pending, published, completed }, ticketsSold30d, revenue30d, bookingsToday, checkInsToday, daily }` |
| GET | `/admin/users` | admin | `USERS` | query `q`, `role` → `{ items: [{ id, fullName, email, role, status, bookings, events }] }` |
| PATCH | `/admin/users/:id` | admin | UPDATE `USERS` | body `{ role?, status? }` → the user. Changing yourself → 422 `SELF_CHANGE`. Deactivating ends that user's sessions; a deactivated user gets 403 `ACCOUNT_DISABLED` at login |
| GET | `/admin/events` | admin | `EVENTS` | query `status` (default `PENDING`) → `{ items: StudioEvent[] }` |
| POST | `/admin/events/:id/approve` | admin | | `PENDING` → `PUBLISHED` (it appears in Discover). Not pending → 409 `BAD_STATUS`; sale window already closed → 422 `SALE_CLOSED` |
| POST | `/admin/events/:id/reject` | admin | | body `{ reason }` (5–300 chars) → back to `DRAFT` with `rejectReason` |
| GET | `/admin/audit` | admin | `AUDIT_LOG` | query `clientRequestId`, `action` (prefix, e.g. `BOOKING`, `CHECK_IN`), `q`, `limit` (≤ 200) → `{ items: AuditRow[] }`, newest first |

`StudioEvent` is `Event` plus `{ description, endsAt, saleStart, saleEnd, maxPerOrder, posterUrl, rejectReason, createdAt, organizerId, organizerName, ticketsSold, revenue, checkedIn, venueLocked }`.

`EventFormBody` (`frontend/src/api/schemas.ts`, the same zod schema the form uses):
```json
{
  "title": "3–80", "subtitle": "3–100", "description": "20–2000", "category": "concert",
  "startsAt": "ISO, in the future", "endsAt": "ISO, after startsAt",
  "saleStart": "ISO", "saleEnd": "ISO, after saleStart and not after startsAt",
  "maxPerOrder": 6, "posterHue": 210, "posterUrl": "data:image/… (≤ 1 MB) or null",
  "venue": { "mode": "existing", "venueId": 3 },
  "tiers": [{ "tierKey": "vip", "name": "Orchestra", "price": 600000 }]
}
```
A custom venue is `{ "mode": "custom", "kind": "stadium", "name": "…", "city": "…", "params": { … generator parameters … } }`; the server clamps the parameters to the ranges in `features/venue/params/fields.ts` and generates the zones and seats.

`POST /holds` also enforces the event's `maxPerOrder` (422 `MAX_PER_ORDER`) and its sale window (422 `SALE_NOT_OPEN` / `SALE_CLOSED`), which is what `trg_bookings_bi` does.

### Booking request (`POST /bookings`)

```json
{
  "clientRequestId": "6f1c…-uuid",
  "holdId": "H-1A2B3C4D",
  "eventId": 118,
  "attendee": { "fullName": "Ayesha Khan", "email": "customer@frontrow.test", "phone": "03001234567" },
  "promoCode": "FRONTROW10",
  "paymentToken": "tok_ok"
}
```
- The id is also sent as the `Idempotency-Key` header.
- `request_hash` covers `eventId, holdId, attendee, promoCode`, not the payment token (a retry may come from a different card, but it's the same order).
- `paymentToken` stands in for a payment gateway: `tok_ok` pays, `tok_decline` fails (402, nothing kept), `tok_timeout` books normally but the mock holds the answer back for 15 s so the client gives up and retries (the retry gets the saved booking).
- Audit actions the mock writes: `HOLD_CREATED`, `HOLD_RELEASED`, `HOLD_EXPIRED`, `BOOKING_CONFIRMED`, `IDEMPOTENT_REPLAY`, `IDEMPOTENCY_CONFLICT`, `BOOKING_FAILED`, `BOOKING_CANCELLED`, plus `EVENT_CREATED`, `EVENT_UPDATED`, `EVENT_SUBMITTED`, `EVENT_APPROVED`, `EVENT_REJECTED`, `CHECK_IN_ACCEPTED`, `CHECK_IN_DUPLICATE`, `CHECK_IN_REJECTED` and `USER_UPDATED`. Only `BOOKING_CONFIRMED` counts as a booking success row.

Response shapes (`frontend/src/api/schemas.ts` is the source of truth):
- `Hold`: `{ holdId, requestId, eventId, status, holdUntil, serverNow, items: HoldItem[], subtotal, event: EventSummary }`. `serverNow` lets the client correct the countdown for clock drift.
- `HoldItem`: `{ seatId|null, seatLabel|null, row|null, zoneId, zoneName, tierKey, tierName, qty, unitPrice }` (standing lines have no seat).
- `Booking`: `{ id, ref, clientRequestId, status, eventId, event, attendee, items, subtotal, discount, total, promoCode, createdAt, cancelledAt, canCancel, cancelBlockedReason, tickets: Ticket[], replayed }`.
- `Ticket`: `{ id, code, bookingId, bookingRef, status, seatLabel, row, zoneName, tierKey, tierName, price, holderName, issuedAt, usedAt, qrPayload, event }`. `qrPayload` is `FRONTROW:1:<ticketCode>:<eventId>`; the gate looks the code up.

Environment (backend `.env.example`, no real values): `ORACLE_USER`, `ORACLE_PASSWORD`, `ORACLE_CONNECT_STRING`, `MONGO_URI`, `JWT_SECRET`, `PORT`.
