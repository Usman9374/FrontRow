# Backend guide

**For Goher.** Everything you need to build the Oracle + MongoDB backend that the FrontRow frontend plugs into.

The frontend is finished and runs end to end on a mock backend (MSW) that lives in the browser. The mock follows the rules in this document, so your backend just has to answer the same requests the same way. You're free to change anything here. If you change a shape, tell Usman so the frontend's `api/schemas.ts` can follow.

**Sources of truth, in order:**
1. `frontend/src/api/schemas.ts`: every request and response shape (zod). If this document and that file disagree, the file wins.
2. `frontend/src/mocks/handlers/*.ts`: the working reference implementation of every endpoint, including the order checks happen in and every error code.
3. This document: the same thing in prose, plus the Oracle and MongoDB design.

Contents
1. [Quick start](#1-quick-start)
2. [Ground rules for every endpoint](#2-ground-rules-for-every-endpoint)
3. [Auth and CORS](#3-auth-and-cors)
4. [Oracle schema](#4-oracle-schema)
5. [PL/SQL](#5-plsql)
6. [MongoDB (reviews)](#6-mongodb-reviews)
7. [API reference](#7-api-reference)
8. [Behaviour the demo depends on](#8-behaviour-the-demo-depends-on)
9. [Analytics SQL](#9-analytics-sql)
10. [Seed data to recreate](#10-seed-data-to-recreate)
11. [Checklist before the viva](#11-checklist-before-the-viva)

---

## 1. Quick start

### Run the frontend against your backend

```bash
cd frontend
npm install
npm run dev:real        # http://localhost:5173, talks to http://localhost:4000/api
```

`dev:real` uses `frontend/.env.real`:

| Variable | Value | Meaning |
|---|---|---|
| `VITE_USE_MOCKS` | `false` | The in-browser mock is off. |
| `VITE_API_URL` | `/api` | The browser calls its own origin. |
| `VITE_API_PROXY` | `http://localhost:4000` | The Vite dev server forwards `/api/*` here. |

Because of the proxy, the browser sees a single origin, so **you don't need CORS while developing**. If your backend runs on another port, put `VITE_API_PROXY=http://localhost:5000` in `frontend/.env.real.local`.

For a deployed build (or to call the backend directly), set `VITE_API_URL=http://your-host:4000/api` and set up CORS as in [section 3](#3-auth-and-cors).

### Try the stub first

`frontend/scripts/stub-api.mjs` is a small Node server with no dependencies. It implements login, `/auth/me`, the event list and detail, cities, the layout, seat status and reviews with the exact shapes and headers the frontend expects:

```bash
cd frontend
npm run stub            # terminal 1: http://localhost:4000/api
npm run dev:real        # terminal 2
```

Log in as `customer@frontrow.test` / `frontrow123`. If the event pages load, the wiring works. Copy from it freely: the CORS block, the error helper and the response shapes are what your server needs too.

### Backend `.env.example` (no real values in git)

```
ORACLE_USER=
ORACLE_PASSWORD=
ORACLE_CONNECT_STRING=localhost:1521/XEPDB1
MONGO_URI=mongodb://localhost:27017/frontrow
JWT_SECRET=
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173
```

The frontend never sees any of these. Its env only holds public `VITE_` URLs.

---

## 2. Ground rules for every endpoint

These come from how the frontend parses responses. Breaking one makes that screen show "The server sent something unexpected" (a `CONTRACT` error), and in dev the browser console prints exactly which field didn't match.

| Rule | Detail |
|---|---|
| **Base path** | Everything is under `/api`. No trailing slash. |
| **JSON only** | `Content-Type: application/json`, both ways. |
| **Never send an empty body** | Not even for DELETE or logout. A 204 or an empty 200 fails parsing. Send the JSON that each endpoint lists below, e.g. `{ "ok": true }`. |
| **One error shape** | Every 4xx/5xx is `{ "error": { "code": "SEAT_TAKEN", "message": "Seat B-14 was just taken.", "field": null } }`. `message` is shown to the user, so write it for a person. `field` puts the message under a form field (names below). An HTML error page or a raw `ORA-00001` becomes a generic "The server returned 500." |
| **Money is paisa** | Integers. Rs 1,500 = `150000`. Prices, totals, discounts, revenue and the `minPrice`/`maxPrice` filters are all in paisa. PERCENT promo `amount` is 1–100. Fields marked `int` in the schemas must be whole numbers, so floor discounts. |
| **Instants are ISO 8601 with `Z`** | e.g. `2026-12-18T14:00:00.000Z`. Store UTC (`TIMESTAMP WITH TIME ZONE`, or UTC in a plain `TIMESTAMP` with the session time zone set). Without the `Z`, the browser reads the time as local. |
| **Days are `yyyy-mm-dd`** | In reports and `daily` arrays: zero-padded and **Pakistan time** (`Asia/Karachi`). In Oracle: `TO_CHAR(CAST(ts AT TIME ZONE 'Asia/Karachi' AS DATE), 'YYYY-MM-DD')`. |
| **camelCase keys** | node-oracledb returns `EVENT_ID` by default. Map columns to the names below (`eventId`). |
| **IDs are numbers…** | `id`, `eventId`, `userId`, `bookingId` and the rest are JSON numbers, not strings. Don't turn on `fetchAsString` for NUMBER. |
| **…except these, which are strings** | Venue layout, zone and seat IDs (`"venue-1"`, `"z-north"`, `"z-north-A-12"`), `holdId` (`"H-1A2B3C4D"`), booking `ref` (`"BK-000123"`), ticket `code` (`"FR-8K2P-91"`), review `_id`, `clientRequestId`, audit `entityId`. |
| **Lowercase values** | Tier keys `vip premium enclosure standard general ga`; categories `cricket football concert theatre festival comedy talk`; venue kinds `stadium arena theatre ground hall`; seat statuses `available held sold blocked`. |
| **UPPERCASE values** | Roles `CUSTOMER ORGANIZER STAFF ADMIN`; event status `DRAFT PENDING PUBLISHED CANCELLED COMPLETED`; booking status `CONFIRMED CANCELLED`; ticket status `VALID USED CANCELLED`; hold status `ACTIVE RELEASED EXPIRED CONVERTED`; scan result `ACCEPTED DUPLICATE REJECTED`; promo kind `PERCENT FIXED`; user status `ACTIVE DISABLED`; trend direction `UP DOWN FLAT`. |
| **Enums are closed** | A value outside those lists fails the whole response. In particular, a booking that is `RESERVED` or `EXPIRED` must not appear in `/me/bookings`: only CONFIRMED and CANCELLED. |
| **Nulls** | Fields the schema marks as optional may be `null` or left out. Required strings (`subtitle`, `city`, `venueName`, `holderName`, `actorName`, `details`, `staffName`…) must never be null: use `NVL(…, '')` or a sensible default. Counts and sums must be numbers, so `NVL(SUM(x), 0)`. |
| **Extra fields are fine** | The frontend ignores keys it doesn't know. |
| **Validation messages** | Use dotted paths for `field`, the same as the request body: `attendee.phone`, `tiers.0.price`, `venue.venueId`. |
| **Request size** | The event form can send a poster as a data URL of up to 1.4 MB. Raise the JSON body limit to about 2 MB (Express defaults to 100 kB). |

Every endpoint can also return these:

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHENTICATED` | No session, or it has expired. The frontend then signs the user out and sends them to `/login?next=<page>`. |
| 403 | `FORBIDDEN` | Signed in, but this role can't do it. |
| 404 | `NOT_FOUND` | No such row, **or the row belongs to someone else** (don't leak that it exists). |
| 422 | `VALIDATION` | The body or query failed validation. `field` says where. |

---

## 3. Auth and CORS

### Sessions

Return a token. That's the simplest option and what the mock does.

- `POST /auth/login` and `POST /auth/register` return `{ user, token }`. The frontend keeps the token in `localStorage` (`frontrow.session`) and sends `Authorization: Bearer <token>` on every request.
- A **JWT** signed with `JWT_SECRET` is fine. Put `sub` (user id), `role` and `tv` (token version, below) in it.
- **httpOnly cookie instead?** That works too: every request is sent with `credentials: 'include'`, and on startup the app always calls `GET /auth/me`, so a cookie session is picked up after a reload. Leave `token` out of the login response in that case.
- **Deactivating a user ends their sessions** (the admin users page relies on this). With JWTs, keep a `TOKEN_VERSION` column on `USERS`, put it in the token, compare it on every request, and bump it on deactivate. A deactivated user's next request gets 401, and their next login gets 403 `ACCOUNT_DISABLED`.
- Hash passwords with bcrypt or argon2. Never return `password_hash`.

`User` (in every auth response): `{ id, fullName, email, role }`.

### CORS (only when the browser calls your backend directly)

`credentials: 'include'` is always set, so a wildcard origin won't work:

```
Access-Control-Allow-Origin: http://localhost:5173        (the exact origin, echoed back)
Access-Control-Allow-Credentials: true
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS
Access-Control-Allow-Headers: Authorization, Content-Type, Accept, Idempotency-Key
Access-Control-Max-Age: 600
Vary: Origin
```

Answer `OPTIONS` preflights with 204. `Max-Age` matters because the seat map polls every 3 seconds. Cookies across different sites need `SameSite=None; Secure`. On `localhost:5173` → `localhost:4000` (same site), `Lax` is fine.

---

## 4. Oracle schema

Primary keys are identity `NUMBER` columns unless noted. Money is `NUMBER(12)` paisa. Timestamps are `TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP`. Lowercase or UPPERCASE CHECK values follow the casing rules in section 2, so values can go straight to JSON.

| # | Table | Columns | Constraints worth showing in the viva |
|---|---|---|---|
| 1 | `ROLES` | role_id, role_name | UNIQUE(role_name), CHECK role_name IN ('CUSTOMER','ORGANIZER','STAFF','ADMIN') |
| 2 | `USERS` | user_id, role_id FK, full_name, email, password_hash, phone, status, token_version DEFAULT 0, created_at | UNIQUE(email) (store it lowercased), NOT NULL password_hash, CHECK status IN ('ACTIVE','DISABLED') |
| 3 | `ORGANIZERS` | organizer_id, user_id FK, org_name, approved | UNIQUE(user_id), CHECK approved IN ('Y','N'). The API's `organizerId` is the **user id**, so join through here or drop this table. |
| 4 | `VENUES` | venue_id, name, kind, city, address, width, height, gen_params CLOB (JSON, custom venues only) | CHECK kind IN ('stadium','arena','theatre','ground','hall') |
| 5 | `VENUE_ASSETS` | asset_id, venue_id FK, ext_id, kind, path_data CLOB, label, label_x, label_y | CHECK kind IN ('pitch','field','stage','screen','gate','label'). Draws the pitch or stage on the map. |
| 6 | `ZONES` | zone_id, venue_id FK, **parent_zone_id FK (self)**, ext_id, name, tier, path_data CLOB, is_standing, capacity, level_no, label_x, label_y, focus_x, focus_y | CHECK is_standing IN ('Y','N'), CHECK capacity > 0, CHECK tier IN (6 tier keys), CHECK level_no IN (1,2,3) |
| 7 | `SEATS` | seat_id, zone_id FK, ext_id, row_label, col_no, seat_label, x, y, is_accessible | UNIQUE(zone_id, row_label, col_no) |
| 8 | `EVENTS` | event_id, organizer_user_id FK, venue_id FK, title, subtitle, category, description CLOB, starts_at, ends_at, sale_start, sale_end, max_per_order, status, poster_hue, poster_url CLOB, reject_reason, created_at | CHECK ends_at > starts_at, CHECK sale_end > sale_start, CHECK sale_end <= starts_at, CHECK max_per_order BETWEEN 1 AND 6, CHECK status IN (5 statuses), CHECK category IN (7 categories), CHECK poster_hue BETWEEN 0 AND 359 |
| 9 | `TICKET_TIERS` | tier_id, event_id FK, tier_key, name, price | UNIQUE(event_id, tier_key), CHECK price > 0 |
| 10 | `EVENT_SEATS` | event_id FK, seat_id FK, tier_id FK, status, hold_id FK, hold_until, version | **PK(event_id, seat_id)**, CHECK status IN ('available','held','sold','blocked') |
| 11 | `HOLDS` | hold_id (string, `H-` + 8 chars), request_id, user_id FK, event_id FK, status, hold_until, subtotal, created_at | UNIQUE(user_id, request_id), CHECK status IN ('ACTIVE','RELEASED','EXPIRED','CONVERTED') |
| 12 | `HOLD_ITEMS` | hold_item_id, hold_id FK, seat_id FK NULL, zone_id FK, tier_id FK, qty, unit_price | CHECK qty > 0. Standing lines have no seat and qty ≥ 1. |
| 13 | `BOOKINGS` | booking_id, ref, **client_request_id**, request_hash, user_id FK, event_id FK, hold_id FK, status, attendee_name, attendee_email, attendee_phone, subtotal, discount, total, promo_id FK NULL, created_at, cancelled_at | **UNIQUE(client_request_id)**, UNIQUE(ref), CHECK status IN ('CONFIRMED','CANCELLED'), CHECK total >= 0, CHECK discount <= subtotal |
| 14 | `BOOKING_ITEMS` | item_id, booking_id FK, seat_id NULL, zone_id FK, tier_id FK, qty, unit_price | CHECK qty > 0 |
| 15 | `TICKETS` | ticket_id, item_id FK, event_id, seat_id NULL, zone_id, ticket_code, status, holder_name, issued_at, used_at | UNIQUE(ticket_code), CHECK status IN ('VALID','USED','CANCELLED'), **plus the index below** |
| 16 | `PROMO_CODES` | promo_id, event_id FK NULL (null = all events), code, kind, amount, usage_limit, used_count, valid_from, valid_to | UNIQUE(code), CHECK kind IN ('PERCENT','FIXED'), CHECK used_count <= usage_limit, CHECK (kind <> 'PERCENT' OR amount BETWEEN 1 AND 100) |
| 17 | `CHECK_INS` | checkin_id, ticket_id FK **NULL** (unknown codes are logged too), ticket_code, event_id FK, staff_id FK, result, reason, scanned_at | CHECK result IN ('ACCEPTED','DUPLICATE','REJECTED') |
| 18 | `AUDIT_LOG` | audit_id, actor_id NULL, actor_name, action, entity, entity_id, client_request_id, details, created_at | NOT NULL action, NOT NULL actor_name (`'system'` for expiry jobs) |
| 19 | `FAVOURITES` | user_id FK, event_id FK, created_at | **PK(user_id, event_id)**, so saving twice is a no-op |

`ext_id` keeps the string IDs the API uses for layouts (`"z-north"`, `"z-north-A-12"`). Use them everywhere the API sends a zone or seat ID: seat status keys, `seatIds` in holds, `zoneId`.

**Why the TICKETS index matters.** A plain `UNIQUE(event_id, seat_id)` fails in two ways:
- Oracle treats `(event, NULL)` pairs as equal, so a second standing ticket for the same event fails.
- A cancelled ticket keeps its seat, so that seat can never be sold again.

Instead, enforce "one live ticket per seat":

```sql
CREATE UNIQUE INDEX ux_tickets_live_seat ON tickets (
  CASE WHEN status <> 'CANCELLED' AND seat_id IS NOT NULL THEN event_id END,
  CASE WHEN status <> 'CANCELLED' AND seat_id IS NOT NULL THEN seat_id END
);
```

This is the last line of defence against a double sale, even if all the PL/SQL fails. Worth a slide.

**3NF notes:**
- Tier price lives in `TICKET_TIERS`, not on every seat.
- A seat's per-event state lives in `EVENT_SEATS`, not in `SEATS`, because one venue hosts many events.
- Booking totals are kept on the booking for the audit trail, but the item lines are the source of truth.

**Hierarchical query (the recursion requirement):** `ZONES.parent_zone_id` lets a stand contain blocks (North Stand → Lower → Block N3). Roll capacity and sales up the tree with `CONNECT BY PRIOR zone_id = parent_zone_id` or a recursive `WITH`. The same tree builds the layout JSON (venue → zones → rows → seats).

**Indexes to compare plans with:**
- `EVENT_SEATS(event_id, status)` for availability.
- `BOOKINGS(user_id, created_at)` for booking history.
- `EVENTS(status, category, starts_at)` for the discover filters.
- `AUDIT_LOG(client_request_id)` for the Retry Lab and the audit filter.
- `CHECK_INS(event_id, scanned_at)` for recent scans.

**Views the endpoints read from:** `v_event_listing` (an event with its price range, seats left and capacity), `v_daily_sales`, `v_daily_tickets` and `v_daily_tickets_by_event` (for the reports).

---

## 5. PL/SQL

| Kind | Name | Called by | What it does |
|---|---|---|---|
| procedure | `sp_hold_seats(p_event_id, p_user_id, p_request_id, p_seat_ids, p_standing, o_hold_id)` | `POST /holds` | Same `(user, request_id)` again → return the existing hold. Otherwise lock the `EVENT_SEATS` rows `FOR UPDATE NOWAIT`. Any seat not `available` (or `held` with an expired `hold_until`) raises `-20001 SEAT_TAKEN`; **map ORA-00054 to that error too**. Check standing capacity. Insert `HOLDS` and `HOLD_ITEMS`, and set the seats to `held` with `hold_until = now + 10 min`. Bump the seat-status version (section 8). |
| procedure | **`sp_book_seats(p_client_request_id, p_request_hash, p_user_id, p_event_id, p_hold_id, p_attendee…, p_promo_code, o_booking_id)`** | `POST /bookings` | **The critical multi-table transaction.** 1) Look up `client_request_id`. Same hash and same user → return the saved booking (replay). Otherwise `RAISE_APPLICATION_ERROR(-20010, 'IDEMPOTENCY_CONFLICT')`. 2) Check that the hold exists, belongs to the user and is ACTIVE. 3) Apply the promo (`fn_apply_promo`). 4) Insert `BOOKINGS`, `BOOKING_ITEMS` and `TICKETS`. Set the seats to `sold`, the hold to `CONVERTED`, and `used_count + 1`. 5) Write the `BOOKING_CONFIRMED` audit row. 6) COMMIT. On any error, `ROLLBACK TO` the savepoint: nothing is left behind and there is no success audit row. |
| procedure | `sp_cancel_booking(p_booking_id, p_user_id)` | `POST /bookings/:id/cancel` | Refused within 48 h of the event or if any ticket is USED. Sets the booking to CANCELLED and its tickets to CANCELLED, frees the seats and bumps the version. |
| procedure | `sp_check_in(p_ticket_code, p_event_id, p_staff_id, o_result, o_reason)` | `POST /gate/scan` | ACCEPTED (and the ticket becomes USED), DUPLICATE or REJECTED. Always inserts a `CHECK_INS` row. |
| procedure | `sp_release_expired_holds` | DBMS_SCHEDULER, every 30–60 s | **The explicit cursor demo**: loop over ACTIVE holds past `hold_until`, set each to EXPIRED, free its seats and write `HOLD_EXPIRED` (actor `'system'`). Also run it (or the same check) on reads of a hold, so expiry looks instant. |
| function | `fn_apply_promo(p_code, p_event_id, p_subtotal) RETURN NUMBER` | `POST /promo/validate`, `sp_book_seats` | Raises `-20020` for an unknown code, the wrong event, an expired code or one that's used up. PERCENT → `FLOOR(subtotal * amount / 100)`; FIXED → `LEAST(amount, subtotal)`. |
| function | `fn_occupancy_pct(p_event_id) RETURN NUMBER` | studio stats | Sold tickets ÷ capacity × 100, to 1 decimal place. |
| trigger | `trg_bookings_bi` (BEFORE INSERT) | | Rejects bookings for events that aren't PUBLISHED or are outside the sale window. |
| trigger | `trg_bookings_au_audit` (AFTER UPDATE OF status) | | Writes `BOOKING_CANCELLED` to `AUDIT_LOG`. |
| anonymous block | test script | | Calls `sp_book_seats` and handles `NO_DATA_FOUND` and the custom errors (-20001, -20010, -20020). |

**Organizer side** (`03_plsql.sql` §12–16):

| Kind | Name | Called by | What it does |
|---|---|---|---|
| procedure | `sp_refund_booking(p_booking_id, p_amount, p_reason, p_actor_id, p_full, p_commit)` | `POST /studio/bookings/:id/refund` | Inserts a `REFUNDS` row and adds to `bookings.refunded_amount`. `p_full = 1` also sets the booking REFUNDED, voids its VALID tickets, frees its seats (new seat version) and gives the promo use back. Refuses more than what's left (-20043) and a full refund once a ticket was scanned (-20044). |
| procedure | `sp_cancel_event(p_event_id, p_reason, p_actor_id, o_bookings, o_refunded)` | `POST /studio/events/:id/cancel` | Explicit `FOR UPDATE` cursor over every CONFIRMED booking → `sp_refund_booking(..., p_commit => 0)`, ends live holds, sets the event CANCELLED with the reason, posts an announcement to ticket holders, one audit row. All or nothing. |
| procedure | `sp_issue_comp(p_event_id, p_tier_key, p_qty, p_name, p_email, p_note, p_actor_id, o_booking_id)` | `POST /studio/events/:id/comps` | A `source = 'COMP'` booking of total 0: first free seats of the tier, then standing places; tickets and seat changes like a sale. -20046 when there aren't enough places. |
| function | `fn_refundable_amount(p_booking_id)` | viva query 16 | What a customer gets back if they cancel now, from the event's `refund_policy` (NONE / 7D / 48H / ALWAYS). |
| function | `fn_event_payout(p_event_id)` | `v_event_payouts` | Gross online sales − refunds − 2.5 % processing − 5 % platform fee (only when `fee_mode = 'ABSORB'`). |

`sp_hold_seats` also refuses a paused event (`-20040 SALES_PAUSED`), a HIDDEN tier (`-20042`) and a tier past its `qty_cap` (`-20041 TIER_SOLD_OUT`, counting confirmed tickets and live holds). `sp_cancel_booking` now follows the event's refund policy and writes a `REFUNDS` row. `fn_apply_promo` refuses paused codes.

New tables: `EVENT_PERFORMERS`, `EVENT_SESSIONS`, `EVENT_FAQS`, `REFUNDS`, `ANNOUNCEMENTS`, `SEAT_BLOCKS`. New columns: `ORGANIZERS` (type, phone, city, website, bio, owns_venue, logo, payout bank/title/last 4), `VENUES` (owner_user_id, facilities JSON, gates, transport), `EVENTS` (event_type, age_limit, doors_at, refund_policy, fee_mode, early bird, sales_paused, cancel_reason, online_url, details_json), `TICKET_TIERS` (qty_cap, perks, visibility), `BOOKINGS` (status REFUNDED, source, refunded_amount, note), `PROMO_CODES` (active, created_by), `EVENT_SEATS.block_id`. New views: `v_event_payouts`, `v_organizer_summary`.

Map the custom errors to HTTP in one place in your API (for example, a `-20001` → 409 `SEAT_TAKEN` lookup).

---

## 6. MongoDB (reviews)

Collection `reviews`. Seed it with 20 or more documents.

```json
{ "_id": ObjectId("…"), "eventId": 112, "userId": 1, "userName": "Ayesha K.",
  "ticketCode": "FR-8K2P-91", "rating": 4, "title": "Great view from the pavilion",
  "body": "…", "tags": ["view", "sound"], "createdAt": ISODate("2026-11-02T18:20:00Z") }
```

- Read: `find({ eventId }).sort({ createdAt: -1 })`. The average and the per-star breakdown come from an `aggregate` with `$group`.
- Write: `insertOne`. Index `{ eventId: 1, createdAt: -1 }`, plus a unique `{ eventId: 1, userId: 1 }` for one review per person.
- In the API response, `_id` becomes a string (`ObjectId.toString()`), `createdAt` becomes ISO with `Z`, and `ticketCode` is **not** returned.
- `userName` is shortened to first name + initial ("Ayesha K.").
- The mongosh demo script covers `insertOne`/`insertMany`, `find`, `updateOne` and `deleteOne`.

---

## 7. API reference

Roles: **C** customer, **O** organizer, **S** staff, **A** admin, **pub** anyone (a token is still read if present). Errors are listed in the order the mock checks them, because the first failing check decides what the user sees. Response types are in `api/schemas.ts`.

### 7.1 Auth

| Method | Path | Who | Body → response | Errors |
|---|---|---|---|---|
| POST | `/auth/login` | pub | `{ email, password }` → 200 `{ user, token }` | 422 `VALIDATION` (`email`/`password`); 401 `INVALID_CREDENTIALS` field `password`; 403 `ACCOUNT_DISABLED` field `email` (only after the password matches) |
| POST | `/auth/register` | pub | `{ fullName 2–80, email, password ≥ 8 with a digit, accountType?: 'CUSTOMER' \| 'ORGANIZER', organizer?: { orgName, orgType, phone, city, website, bio, ownsVenue } }` → **201** `{ user, token }`. `accountType: 'ORGANIZER'` creates an ORGANIZER and its `ORGANIZERS` row in one transaction (organizer fields are required only then, errors like `organizer.phone`). `user.orgName` is the brand. | 422 `VALIDATION` (`fullName`/`email`/`password`); 409 `EMAIL_TAKEN` field `email` (case-insensitive) |
| GET | `/auth/me` | any | → `{ user }` | 401 |
| POST | `/auth/logout` | any | → `{ ok: true }` (always 200, even without a session) | |

### 7.2 Public events and venue

| Method | Path | Who | Response | Notes and errors |
|---|---|---|---|---|
| GET | `/events` | pub | `{ items: Event[], total, page, pageSize }` | Query: `q` (case-insensitive, matches title, subtitle, venue and city), `category`, `city` (exact), `from`/`to` (`yyyy-mm-dd`, Pakistan days, inclusive), `minPrice`/`maxPrice` (paisa: an event matches when `priceTo >= minPrice AND priceFrom <= maxPrice`), `sort` (`date` soonest first, `price` cheapest first, `popular` lowest `seatsLeft/capacity` first), `page` (default 1), `pageSize` (default 12, max 50). **PUBLISHED only.** |
| GET | `/cities` | pub | `{ items: string[] }` | Distinct cities of published events, sorted. |
| GET | `/events/:id` | pub | `Event` | PUBLISHED or COMPLETED (finished events show their reviews); anything else → 404. |
| GET | `/events/:id/layout` | pub | `VenueLayout` | The hierarchical query. Cache it per venue. 404 `NOT_FOUND`, 404 `NO_LAYOUT`. |
| GET | `/events/:id/seat-status` | pub | `{ version, full, seats, zones }` | See section 8. PUBLISHED only (the page doesn't poll finished events). |

`Event`: `{ id, title, subtitle, category, city, venueId, venueName, venueKind, startsAt, status, posterHue, tiers: [{ tierKey, name, price }], priceFrom, priceTo, seatsLeft, capacity, posterUrl?, description? }`.

`VenueLayout`:
```
{ id, name, kind, bounds: { w, h },
  assets: [{ id, kind, path, label?, labelAt?: { x, y } }],
  zones:  [{ id, name, tier, path, standing, capacity, level?, labelAt?, focus?,
             rows: [{ label, focus?, seats: [{ id, label, x, y, col, accessible? }] }] }] }
```
`path` is SVG path data in the layout's coordinate space (`bounds`). A standing zone has `standing: true` and `rows: []`. The generators in `frontend/src/features/venue/generators/*.ts` produce every seeded layout. Either run them once in Node and insert the output, or port them to SQL. Running them in Node is much easier.

### 7.3 Holds, checkout and bookings

| Method | Path | Who | Body → response | Errors, in order |
|---|---|---|---|---|
| POST | `/holds` | C (A for the Retry Lab) | `{ eventId, seatIds: string[], standing: [{ zoneId, qty }], requestId }` → **201** `Hold` | 1) 422 `VALIDATION` (`requestId` under 8 chars, `eventId`). 2) Same user + same `requestId`: still ACTIVE → **200** with the same hold; otherwise 409 `HOLD_EXPIRED`. 3) 404 `NOT_FOUND` (not on sale). 4) 422 `SALE_NOT_OPEN`. 5) 422 `SALE_CLOSED` (also once the event has started). 6) 422 `VALIDATION` "Pick at least one seat." 7) 422 `MAX_PER_ORDER` (limit = `min(6, event.maxPerOrder)`). 8) 422 `VALIDATION` (duplicate seat). 9) 404 `NO_LAYOUT`. 10) 422 `VALIDATION` (unknown seat). 11) **409 `SEAT_TAKEN`**, with the taken seat labels in the message. 12) 422 `VALIDATION` (unknown standing zone). 13) 409 `SEAT_TAKEN` ("X just sold out." / "Only N places left in X."). |
| GET | `/holds/:id` | owner (C/A) | → `Hold` | Expire it first if `hold_until` has passed. 404 `HOLD_NOT_FOUND` (also for someone else's hold). |
| DELETE | `/holds/:id` | owner | → `Hold` (RELEASED; a hold that isn't ACTIVE comes back unchanged) | 404 `HOLD_NOT_FOUND`. Writes `HOLD_RELEASED`. |
| POST | `/promo/validate` | C/A | `{ code, eventId, subtotal }` → `{ code, kind, amount, discount }` | The code is trimmed and uppercased. 422 `VALIDATION` field `promoCode` (empty); 422 `PROMO_INVALID` field `promoCode` (not found / wrong event / expired / used up). Note: the body field is `code`, but the error field is `promoCode`. |
| POST | `/bookings` | C (A for the Retry Lab) | See "Booking request" below → **201** `Booking` | 1) 422 `VALIDATION` with dotted fields: `clientRequestId` (must be a UUID), `attendee.fullName`, `attendee.email`, `attendee.phone`, `paymentToken`. 2) **Idempotency, before anything else:** same id + same hash + same user → **200** with the saved booking and `replayed: true`; same id with anything else → **409 `IDEMPOTENCY_CONFLICT`**. 3) 404 `HOLD_NOT_FOUND`. 4) 422 `VALIDATION` (hold is for another event). 5) 409 `HOLD_EXPIRED` (expired, released, or already CONVERTED by a different request id). 6) 422 `PROMO_INVALID` field `promoCode`. 7) **402 `PAYMENT_DECLINED`**: release the hold, keep nothing, write `BOOKING_FAILED`. |
| GET | `/me/bookings` | C/A | → `{ items: Booking[] }`, newest first | |
| POST | `/bookings/:id/cancel` | owner | → `Booking` | 404 `NOT_FOUND`; 409 `CANCEL_NOT_ALLOWED` (already cancelled); 422 `CANCEL_NOT_ALLOWED` (under 48 h to go, or a ticket was USED) |
| GET | `/me/tickets` | C/A | → `{ items: Ticket[] }`, soonest event first, all statuses | |
| GET | `/tickets/:code` | owner C, S, A | → `Ticket` | The code is uppercased. 403 for organizers. 404 for an unknown code or another customer's ticket. |

**Booking request:**
```json
{
  "clientRequestId": "6f1c2a0e-…-uuid",
  "holdId": "H-1A2B3C4D",
  "eventId": 118,
  "attendee": { "fullName": "Ayesha Khan", "email": "customer@frontrow.test", "phone": "03001234567" },
  "promoCode": "FRONTROW10",
  "paymentToken": "tok_ok"
}
```
- The same id is also sent as the `Idempotency-Key` header. Treat the body field as the real one (or reject the request when the two differ).
- `request_hash` = a hash of `eventId, holdId, fullName (trimmed), email (lowercased), phone (trimmed), promoCode (uppercased, or null)`. **Not the payment token**: a retry may come from a different card, but it's the same order.
- `paymentToken` stands in for a payment gateway: `tok_ok` pays; `tok_decline` → 402 with nothing kept; `tok_timeout` books normally but **waits 15 s before answering** (see section 8).

**Shapes:**
- `Hold`: `{ holdId, requestId, eventId, status, holdUntil, serverNow, items: HoldItem[], subtotal, event: EventSummary }`. `serverNow` is your clock at the moment of answering, which the countdown uses to correct for drift.
- `HoldItem`: `{ seatId|null, seatLabel|null, row|null, zoneId, zoneName, tierKey, tierName, qty, unitPrice }`. Standing lines have null seat fields.
- `EventSummary`: `{ id, title, subtitle, category, startsAt, venueName, city, posterHue, posterUrl?, status }`.
- `Booking`: `{ id, ref, clientRequestId, status, eventId, event, attendee: { fullName, email, phone }, items: HoldItem[], subtotal, discount, total, promoCode|null, createdAt, cancelledAt|null, canCancel, cancelBlockedReason|null, tickets: Ticket[], replayed }`.
- `Ticket`: `{ id, code, bookingId, bookingRef, status, seatLabel|null, row|null, zoneName, tierKey, tierName, price, holderName, issuedAt, usedAt|null, qrPayload, event }`. `qrPayload` is `FRONTROW:1:<code>:<eventId>`.

### 7.4 Favourites

| Method | Path | Who | Response | Errors |
|---|---|---|---|---|
| GET | `/me/favourites` | C | `{ ids: number[], items: Event[] }` (published only, soonest first) | 401, 403 |
| PUT | `/me/favourites/:eventId` | C | Same shape, after saving (idempotent) | 401, 403, 404 (not published) |
| DELETE | `/me/favourites/:eventId` | C | Same shape, after removing (idempotent, never 404) | 401, 403 |

### 7.5 Reviews (MongoDB)

| Method | Path | Who | Body → response | Errors |
|---|---|---|---|---|
| GET | `/events/:id/reviews` | pub | → `{ items: Review[], count, average, breakdown: [n1,n2,n3,n4,n5], canReview, reason|null }` | 404 (not published or completed). `average` is rounded to 1 decimal; null or 0 when there are none. `breakdown` must have exactly 5 numbers. `canReview` and `reason` depend on the caller. |
| POST | `/events/:id/reviews` | C who attended | `{ rating 1–5, title 3–80, body 10–1000, tags ≤ 5 × 1–20 chars }` → **201** `Review` | 404; 401; 403 `REVIEW_NOT_ALLOWED` (not a customer); 409 `REVIEW_NOT_ALLOWED` (already reviewed, or no USED ticket and no VALID ticket for an event that has started); 422 `VALIDATION` field `rating`/`title`/`body`/`tags`. Permission is checked before the body. |

`Review`: `{ _id, eventId, userId, userName, rating, title, body, tags, createdAt }`.

### 7.6 Organizer studio (O and A; organizers only see their own events, admins see all)

| Method | Path | Query / body → response | Notes and errors |
|---|---|---|---|
| GET | `/studio/stats` | `days` (7–90, default 30) → `{ days, stats: { ticketsSold, revenue, occupancyPct, checkIns }, daily: [{ day, tickets, revenue }], upcoming: StudioEvent[] }` | Each stat is `{ value, changePct|null }` against the previous `days`. `changePct` is null when the earlier figure is 0; for occupancy it's the change in percentage points. Occupancy = confirmed tickets ÷ capacity over published events. `upcoming` = future PUBLISHED events, soonest first, max 6. |
| GET | `/studio/reports/:type` | `type` = `running-total`, `moving-avg`, `tier-rank` or `trend`; query `eventId?`, `days?` (7–120, default 30; only moving-avg and trend use it) → `{ type, sql, rows }` | `sql` is the query text, shown on the page. Row shapes are in section 9. 404 for an unknown type. |
| GET | `/studio/venues` | → `{ items: [{ id, name, kind, city, capacity, tierKeys[] }] }` | `tierKeys` in the order `vip premium enclosure standard general ga`. |
| GET | `/studio/venues/:id/layout` | → `VenueLayout` | 404 |
| GET | `/studio/events` | `q?`, `status?` (`DRAFT`, `PENDING`, `PUBLISHED`, `COMPLETED`, or `REJECTED` = a draft with a reject reason) → `{ items: StudioEvent[] }`, newest `startsAt` first | |
| GET | `/studio/events/:id` | → `StudioEvent` | 404, also for someone else's event |
| POST | `/studio/events` | `EventFormBody` → **201** `StudioEvent` (DRAFT) | See below |
| PUT | `/studio/events/:id` | `EventFormBody` → 200 `StudioEvent` (the status doesn't change) | 404; 422 `EVENT_LOCKED` (COMPLETED or CANCELLED), checked before the body; then as POST. Once PUBLISHED, the venue and tier list are fixed and only the prices change. |
| POST | `/studio/events/:id/submit` | → `StudioEvent` (PENDING, reject reason cleared) | 404; 409 `BAD_STATUS` (not a draft); 422 `VALIDATION` field `startsAt` (date passed); 422 `VALIDATION` field `saleEnd` (sales would already be closed) |
| GET | `/studio/events/:id/bookings` | `q?`, `status?` (`CONFIRMED`/`CANCELLED`), `tier?`, `page`, `pageSize` (default 50, max 20,000: the CSV export asks for everything) → `{ items: AttendeeRow[], total, page, pageSize, summary: { bookings, tickets, revenue, checkedIn } }` | One row per booking per tier, newest first. `summary` counts CONFIRMED only. `AttendeeRow`: `{ ref, name, email, tierKey, tierName, qty, total, status, checkedIn, createdAt }`. |

**`EventFormBody`** (the same zod schema the form uses, so the rules match exactly):
```json
{
  "title": "3–80", "subtitle": "3–100", "description": "20–2000", "category": "concert",
  "startsAt": "ISO, in the future", "endsAt": "ISO, after startsAt",
  "saleStart": "ISO", "saleEnd": "ISO, after saleStart, not after startsAt",
  "maxPerOrder": 6, "posterHue": 210, "posterUrl": "data:image/… (≤ 1.4 M chars) or null",
  "venue": { "mode": "existing", "venueId": 3 },
  "tiers": [{ "tierKey": "vip", "name": "Orchestra", "price": 600000 }]
}
```
A custom venue is `{ "mode": "custom", "kind": "stadium", "name": "…", "city": "…", "params": { … } }`. Clamp `params` to the ranges in `frontend/src/features/venue/params/fields.ts`, then generate zones and seats with the same generators (Node can import them). Editing an event on a custom venue updates that venue rather than creating another one.

POST/PUT errors, all 422 `VALIDATION` with `field`:
- anything in the schema, with the dotted path (e.g. `tiers.0.price`);
- `title`: the same owner already has an event with this title (case-insensitive, completed events excluded);
- `venue.venueId`: unknown venue;
- `venue`: a custom layout outside 10–80,000 people;
- `tiers`: a tier in the venue has no price (tiers that aren't in the venue are ignored).

`StudioEvent` = `Event` + `{ description, endsAt, saleStart, saleEnd, maxPerOrder, rejectReason|null, createdAt, organizerId, organizerName, ticketsSold, revenue, checkedIn, venueLocked }`. `venueLocked` is true for PUBLISHED and COMPLETED events.

The create/edit body also carries `details` (event type, age limit, languages, tags, doors, lineup, sessions, refund policy, fee mode, early bird, FAQs, policies, contact, sponsors, gallery, video, livestream, terms), each tier's `cap`, `perks` and `visibility`, and a custom venue's `info` (address, facilities, gates, transport). The schema is `frontend/src/api/organizer.contract.ts`, copied byte for byte to `backend/src/schemas/`. Extra 422s: `tiers.N.cap` above the tier's places; `tiers` when every tier is hidden.

### 7.6b Organizer hub (O and A)

| Method | Path | Body → response |
|---|---|---|
| GET / PUT | `/studio/profile` (O) | `OrganizerProfileBody` → `OrganizerProfile` (with the onboarding `steps`) |
| GET | `/organizers/:id` (pub) | → `OrganizerPublic` (brand, bio, stats, upcoming and past events) |
| PUT | `/studio/venues/:id` | `{ name, city, info }` → `{ ok }`; owner (or admin) only |
| GET | `/studio/events/:id/overview` | → `{ event, tiers (sold/comps/blocked/revenue per tier), blocks, zones (free places), payout, promos, announcements }` |
| GET | `/studio/bookings/:id` | → `ManagedBooking` (items, tickets, refund history) |
| POST | `/studio/bookings/:id/refund` | `{ amount, reason, full }` → `ManagedBooking` |
| POST | `/studio/bookings/:id/resend`, `/check-in` | → `{ ok, sentTo }` / `ManagedBooking` |
| POST | `/studio/events/:id/pause` | `{ paused }` → `StudioEvent` (PUBLISHED only, else 409 `BAD_STATUS`) |
| POST | `/studio/events/:id/cancel` | `{ reason ≥ 10 }` → `StudioEvent` |
| POST | `/studio/events/:id/duplicate` | → **201** `StudioEvent` (a DRAFT copy, dates moved on) |
| POST / PATCH | `/studio/events/:id/promos`, `/studio/promos/:id` | `PromoBody` → **201** `StudioPromo`; `{ active }` → `StudioPromo` (409 `CODE_TAKEN`) |
| POST | `/studio/events/:id/comps` | `{ name, email, tierKey, qty 1–20, note }` → **201** `ManagedBooking` |
| POST / DELETE | `/studio/events/:id/blocks`, `/studio/blocks/:id` | `{ label, zoneId, count }` → **201** `{ ok }` |
| POST | `/studio/events/:id/announcements` | `{ title, body }` → **201** `Announcement` |
| GET | `/studio/payouts` | → `{ items: Payout[], totals, account }` |
| GET | `/me/inbox` (any signed-in) | → `{ items: Announcement[] }` for events the user has bookings for |

Bookings now carry `refundedAmount`, `refundPolicy`, `refundReason` and `source`; status can be `REFUNDED`. Attendee rows carry `id`, `refundedAmount` and `source`.

### 7.7 Gate (S and A)

| Method | Path | Body / query → response | Notes |
|---|---|---|---|
| GET | `/gate/events` | → `{ items: [{ id, title, subtitle, category, startsAt, venueName, city, posterHue, tickets, checkedIn }] }` | PUBLISHED events starting from 12 h ago onwards, soonest first |
| POST | `/gate/scan` | `{ eventId, ticketCode }` → 200 `{ result, reason, ticket|null, scannedAt, firstScannedAt|null }` | **Always 200**, even for REJECTED and DUPLICATE. `ticketCode` is a typed code (any case, spaces removed) or the QR text `FRONTROW:1:<code>:<eventId>`. Unknown code, another event's ticket or a cancelled ticket → REJECTED (`ticket` null for another event). Already USED → DUPLICATE with `firstScannedAt`. VALID → mark it USED, ACCEPTED. Every scan inserts a `CHECK_INS` row. 422 `VALIDATION`; 404 (event). |
| GET | `/gate/scans` | `eventId` → `{ items: [{ id, ticketCode, result, reason, holderName|null, seat|null, tierKey|null, staffName, scannedAt }] }` | Last 20, newest first |

### 7.8 Admin (A)

| Method | Path | Body / query → response | Notes and errors |
|---|---|---|---|
| GET | `/admin/stats` | → `{ usersByRole: { CUSTOMER, ORGANIZER, STAFF, ADMIN }, disabledUsers, events: { draft, pending, published, completed }, ticketsSold30d, revenue30d, bookingsToday, checkInsToday, daily }` | `usersByRole` must have **exactly those four keys** (active users only). `bookingsToday` counts confirmed bookings only. |
| GET | `/admin/users` | `q?` (name or email), `role?` → `{ items: [{ id, fullName, email, role, status, bookings, events }] }` | |
| PATCH | `/admin/users/:id` | `{ role?, status? }` → the user | 404; 422 `VALIDATION` (neither given); 422 `SELF_CHANGE` field `role`/`status`. Disabling ends the user's sessions. Writes `USER_UPDATED`. |
| GET | `/admin/events` | `status` (default `PENDING`) → `{ items: StudioEvent[] }`, soonest first | |
| POST | `/admin/events/:id/approve` | → `StudioEvent` (PUBLISHED, now in Discover) | 404; 409 `BAD_STATUS` (not pending); 422 `SALE_CLOSED` (`saleEnd` has passed) |
| POST | `/admin/events/:id/reject` | `{ reason 5–300 }` → `StudioEvent` (back to DRAFT with `rejectReason`) | 404; 409 `BAD_STATUS` (checked before the body); 422 `VALIDATION` field `reason` |
| GET | `/admin/audit` | `clientRequestId?` (**prefix** match: the table shows the first 8 characters), `action?` (prefix: the UI sends `BOOKING`, `HOLD`, `IDEMPOTEN`, `EVENT`, `CHECK_IN`, `USER`), `q?` (actor, details, entity id), `limit` (default 50, max 200) → `{ items: [{ id, actorId|null, actorName, action, entity, entityId|null, clientRequestId|null, details, createdAt }] }`, newest first | Use `LIKE :p \|\| '%'` for both prefixes. `IDEMPOTEN` has to match both `IDEMPOTENT_REPLAY` and `IDEMPOTENCY_CONFLICT`. |

**Audit actions** (the UI colours and filters by these names): `HOLD_CREATED`, `HOLD_RELEASED`, `HOLD_EXPIRED`, `BOOKING_CONFIRMED`, `IDEMPOTENT_REPLAY`, `IDEMPOTENCY_CONFLICT`, `BOOKING_FAILED`, `BOOKING_CANCELLED`, `EVENT_CREATED`, `EVENT_UPDATED`, `EVENT_SUBMITTED`, `EVENT_APPROVED`, `EVENT_REJECTED`, `CHECK_IN_ACCEPTED`, `CHECK_IN_DUPLICATE`, `CHECK_IN_REJECTED`, `USER_UPDATED`. Only `BOOKING_CONFIRMED` counts as a successful booking.

---

## 8. Behaviour the demo depends on

**Seat status polling.** The seat map asks `GET /events/:id/seat-status` once, then every 3 s with `?since=<version>` (it pauses while the tab is hidden).
- Keep a per-event, ever-increasing `version` (a sequence, or a `SEAT_CHANGES(event_id, version, seat_id, status)` log table).
- No `since`, or a `since` older than your log → `full: true` and **only the seats that aren't available** (everything not listed is available).
- Otherwise → `full: false` and only the seats that changed after `since`, **including seats freed back to `available`**.
- `zones` must always list **every** zone (seated and standing) as `{ left, capacity }`. The client replaces its whole copy each time.

**Holds expire.** Ten minutes. Run `sp_release_expired_holds` from DBMS_SCHEDULER, and check expiry when reading a hold, so an expired hold never shows as ACTIVE.

**The race (T04).** Ten parallel `POST /holds` for one seat must give exactly **one 201 and nine 409 `SEAT_TAKEN`**: never a 500. With `FOR UPDATE NOWAIT`, the losers get ORA-00054, which you have to map to 409. The Retry Lab finds the winner's audit row by `HOLD_CREATED` with `details` that **start with `"<seatLabel> "`** (the mock writes `"B-14 until 7:42:10 PM"`; several seats are comma-separated), so keep that format.

**Idempotency (T09–T11).** The Retry Lab (`/dev/retry-lab`, admin) sends:
- T09: a new id → 201, one `BOOKING_CONFIRMED`.
- T10: the same id and body again → **200** with the same booking, `replayed: true`, and an `IDEMPOTENT_REPLAY` audit row. Still exactly one `BOOKING_CONFIRMED` for that id.
- T11: the same id with a changed body → **409 `IDEMPOTENCY_CONFLICT`**, an `IDEMPOTENCY_CONFLICT` audit row, and nothing else changes.

**Lost response.** Checkout gives up after **8 s** and offers "Retry safely" with the same id and body. With `tok_timeout`, commit the booking, then **wait 15 s before answering**. The retry then gets the saved booking ("Already booked, here are your tickets"). Without the delay that path can't be demoed.

**Declined payment.** 402, the hold is released, there's no booking and no `BOOKING_CONFIRMED` row, and the seats show as available again.

**Cancelling** frees the seats (bump the version) and cancels the tickets. The checks: at least 48 h before the event and no USED ticket.

---

## 9. Analytics SQL

Shown on `/studio/reports`, one card per report, each with its chart and its SQL. Scope to the organizer's events (admins see all). Days are Pakistan `yyyy-mm-dd`, money is paisa.

| Report | Window function | Rows |
|---|---|---|
| `running-total` | `SUM(SUM(total)) OVER (PARTITION BY event_id ORDER BY booking_day)` | `{ eventId, eventTitle, day, revenue, runningRevenue }`, over each event's whole sale window |
| `moving-avg` | `AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)` | `{ day, tickets, movingAvg7 }`, the last `days` days across the caller's events, **including days with 0 tickets** (generate the calendar with `CONNECT BY LEVEL <= :days` and outer join) |
| `tier-rank` | `RANK() OVER (PARTITION BY event_id ORDER BY SUM(qty * unit_price) DESC)` | `{ eventId, eventTitle, tierKey, tierName, revenue, tickets, rnk }` |
| `trend` | `tickets - LAG(tickets) OVER (PARTITION BY event_id ORDER BY day)` | `{ eventId, eventTitle, day, tickets, prevTickets, delta, direction }`. On the first day `prevTickets` is 0 (`NVL`). `direction` is UP, DOWN or FLAT from the sign of `delta`. |

Count only CONFIRMED bookings. The query text to return in `sql` (the mock uses these, in `frontend/src/mocks/analytics.ts`):

```sql
-- running-total
SELECT event_id, booking_day, SUM(total) AS revenue,
       SUM(SUM(total)) OVER (PARTITION BY event_id ORDER BY booking_day) AS running_revenue
  FROM v_daily_sales GROUP BY event_id, booking_day;
-- moving-avg
SELECT day, tickets,
       AVG(tickets) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS moving_avg_7
  FROM v_daily_tickets;
-- tier-rank
SELECT event_id, tier_key, SUM(qty * unit_price) AS tier_revenue,
       RANK() OVER (PARTITION BY event_id ORDER BY SUM(qty * unit_price) DESC) AS rnk
  FROM booking_items JOIN ticket_tiers USING (tier_id) GROUP BY event_id, tier_key;
-- trend
SELECT event_id, day, tickets,
       LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS prev_tickets,
       tickets - LAG(tickets) OVER (PARTITION BY event_id ORDER BY day) AS delta
  FROM v_daily_tickets_by_event;
```

The mock has no real sales history behind the seeded seat maps, so it invents one deterministically (every sold seat belongs to a made-up booking on some day of the sale window). The attendee list marks those rows with `synthetic: true`. Your backend doesn't need to send that field. For good-looking charts in the viva, seed a few hundred bookings spread over the sale windows.

---

## 10. Seed data to recreate

**Users** (password `frontrow123` for all, bcrypt-hashed):

| Role | Email | Name |
|---|---|---|
| CUSTOMER | `customer@frontrow.test` | Ayesha Khan |
| ORGANIZER | `organizer@frontrow.test` | Bilal Ahmed |
| STAFF | `staff@frontrow.test` | Sana Malik |
| ADMIN | `admin@frontrow.test` | Hamza Raza |
| CUSTOMER (DISABLED) | `disabled@frontrow.test` | Disabled Demo (shows `ACCOUNT_DISABLED`) |

**Venues:** one of each kind from the generators: a cricket stadium (about 26k seats, 8 stands, 2 tiers), an arena, a theatre, an open-air ground (standing only) and a university hall.

**Events:** about 20 across the 7 categories and several cities. Most should be PUBLISHED and upcoming, a couple COMPLETED (with reviews and USED tickets for the demo customer so a review can be written straight away), and one or two PENDING for the approval queue. Pre-sell some seats per event so the maps look alive.

**Promo codes:**

| Code | Kind | Rule |
|---|---|---|
| `FRONTROW10` | PERCENT 10 | all events |
| `WELCOME500` | FIXED 50000 (Rs 500) | all events |
| `QALANDARS25` | PERCENT 25 | one event only |
| `SUMMER20` | PERCENT 20 | expired |
| `EARLYBIRD` | FIXED 100000 (Rs 1,000) | used up (`used_count = usage_limit`) |

---

## 11. Checklist before the viva

- [ ] `npm run dev:real` loads Discover, and an event page and its seat map from your backend.
- [ ] Each demo account logs in and lands on its home. A wrong role gets the 403 page; a disabled account gets `ACCOUNT_DISABLED`.
- [ ] A full booking works: pick seats → hold → pay → ticket in the wallet → scan at the gate (ACCEPTED, then DUPLICATE).
- [ ] The Retry Lab shows T04 (1 winner, 9 × 409), T09, T10 (replay, one success row) and T11 (409 conflict).
- [ ] Declined payment: no booking and the seats are free again. Lost response: the retry returns "Already booked".
- [ ] Organizer creates → submits → admin approves → the event appears in Discover.
- [ ] All four reports render; the dashboard numbers aren't zero.
- [ ] Reviews: the demo customer can post one on a completed event; a second attempt gets 409.
- [ ] The browser console shows no `[api] … does not match contract` errors while clicking through.
- [ ] No secrets in git: `.env` is ignored and `.env.example` has empty values.

`docs/TEST_EVIDENCE.md` lists which screen proves each test case (T01–T13).
