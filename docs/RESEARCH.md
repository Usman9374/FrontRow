# Research notes

We looked at five open-source ticketing projects before designing FrontRow. This file records what each one does well, what we're borrowing (ideas, not code), and what we're skipping.

**Licensing:** Reservita and Ticket are MIT. Hi.Events is AGPL-3.0. QuickTix and Tickify have no license file, which means all rights reserved. So the rule for this project is simple: **we read them for ideas and write our own code.** Nothing gets copied in.

| Repo | Stack | What it's best at | License |
|---|---|---|---|
| [Tickify](https://github.com/psang39/tickify) | React 19, Tailwind v4, shadcn, **react-konva**, zustand, Express, MongoDB, Redis | The interactive seat map and seat holds | none |
| [QuickTix](https://github.com/asyncsourav/quicktix) | React 18, plain CSS, STOMP websockets, Spring Boot, Postgres | Stopping double bookings at the database level | none |
| [Ticket](https://github.com/toaandri/ticket) | React 19, React Query, hand-written CSS, Django, Postgres | Customer UX: discovery, checkout, ticket wallet | MIT |
| [Reservita](https://github.com/Bahaaio/Reservita) | Plain HTML/CSS/JS, FastAPI, SQLModel | A simple schema, VIP seats, reviews, confetti | MIT |
| [Hi.Events](https://github.com/HiEventsDev/Hi.Events) | React 19, Mantine, TanStack Query, Laravel, Postgres | The organizer side: dashboard, tiers, promo codes, check-in, reports | AGPL-3.0 |

What **none** of them have: a 3D venue view, a cricket stadium layout, a consistent color system for ticket tiers, or motion design beyond basic CSS transitions. That's where FrontRow has to go further.

---

## 1. Tickify: the seat map reference

This is the only one with a real venue map, so it's the one we studied most closely.

**How the layout is stored.** The organizer uploads an SVG and the backend parses it using id naming rules (`zone_North_Stand`, `row-A`, `seat-12`, `asset_stage`). Each seat keeps the x/y of its circle in the SVG, so curved rows and bowl shapes come for free.
- Seat: `{seat_number, x, y, zone_id, row, col_index, tier, ticket_type_id, status}`
- Zone: `{name, path_data, color, capacity, is_standing, ticket_type_id}`
- Assets such as the stage or pitch are plain paths with labels.

**Layout and status are fetched separately.** `GET /seat-map/layout` sends the geometry, which is large but never changes. `GET /seat-map/status` sends `{seatId: status}`, which is small and changes all the time. Live updates only touch the status map. **We're keeping this split.**

**Rendering** (`frontend/src/features/seatmap/components/StageCanvas.tsx`):
- One Konva stage with three layers: assets, zones, seats.
- **Two zoom levels:** zoomed out, you see colored zones you can click. Clicking one zooms to fit it, and past 1.5× scale the individual seats appear.
- The mouse wheel zooms toward the cursor, with buttons as a fallback. The map fits itself to the screen on load.
- A 140×140 minimap in the corner shows the current viewport as a rectangle.
- Each `SeatNode` is memoized and drawn with `perfectDrawEnabled={false}`, which is what keeps thousands of seats smooth.

**Selection rules:**
- "Pick N together" (1–4): hovering highlights a run of N free seats in a row.
- **No orphan seats:** you can't pick seats that would leave a single empty seat stuck between taken ones.
- Hover tooltips show the seat labels and total price, or a red explanation of why a selection isn't allowed.
- Hovering a zone shows "N left · from X".

**Holds and safe retries:**
- Holding seats is one atomic step. Every seat is checked and then marked held, or nothing changes.
- The hold is tied to a `reservationId` created before anything is written, so **sending the same id again changes nothing.** This is exactly the `client_request_id` behaviour our course brief asks for.
- Holds expire after 10 minutes. A unique index on `(event_id, seat_id)` in the tickets table is the last line of defence.

**Countdown:** it adjusts for the difference between the server's clock and the browser's, so a timer won't run fast or slow on someone's machine.

**QR tickets:** the code changes every 30 seconds (TOTP), so a screenshot of a ticket can't be reused.

**What we skip:** Redis, Kafka, the waiting room and the separate Expo scanner app. They're overkill for a course project.

## 2. QuickTix: double booking, done in the database

**The seat grid** is a basic 10-column CSS grid, so there's nothing to borrow visually.

**The database side is the useful part:**
- `seats.version` gives optimistic locking. If two people book the same seat, one update fails and the API returns **409 Conflict**.
- `UNIQUE(event_id, seat_label)` stops duplicate seats, and an index on `(event_id, status)` speeds up availability lookups.
- `scripts/race.mjs` sends 10 booking requests for one seat at the same moment and checks that exactly 1 succeeds. **We'll do the same thing in our Retry Lab** for test cases T09–T11.

**UX worth copying:** if someone else books a seat you had selected, it's removed from your selection and you're told about it.

**Missing:** there's no idempotency key, no hold or countdown, and no QR tickets.

## 3. Ticket (toaandri): customer UX

This is the most polished customer flow of the five.

**Discover page:**
- Search, city, sort and category filters are all kept in the URL, so a filtered view can be shared or bookmarked.
- Grid/list toggle, skeleton cards while loading, a live result count and a "clear filters" button.

**Cmd/Ctrl+K search:** a quick-search dialog for both pages and events.

**Checkout:**
- A step bar: **Select → Hold → Payment → Ready**.
- Hold countdown: "Held for m:ss", which turns amber in the last 60 seconds.
- A promo code field with a subtotal / discount / total breakdown.
- Simulated payment with selectable outcomes (success, decline, timeout). This is useful for demoing failure cases.

**Ticket wallet:** tickets have two punched notches on the sides, plus QR and PDF download.

**Gate scanner (`/gate`):** reads QR codes with the browser's `BarcodeDetector` or a typed code, then shows a large green ACCEPTED or red DUPLICATE/REJECTED panel.

**Theming:** light and dark themes through a `data-theme` attribute, a header toggle that switches all motion off, and support for the system's reduced-motion setting.

**Motion:** fade-up reveals with a stagger, a per-route page transition, cards that lift on hover, and a "pop" on success.

**Data model ideas:**
- `TicketType(kind GENERAL|ASSIGNED, price_minor, quota, per_order_limit)`
- `Reservation(expires_at)` → `Order` → `Ticket(token_hash, status VALID/USED)`
- `Promotion(PERCENT|FIXED, usage_limit, per_user_limit, window)`
- `CheckIn(result)`
- Money is stored as integer minor units (e.g. paisa rather than rupees).

**Missing:** no reviews, and seats are a plain grid.

## 4. Reservita: simple workflow and schema

**The schema maps to Oracle almost 1:1:**
- `user`, `event`, `eventseat(seat_type regular|vip)`
- `ticket` with `UNIQUE(event_id, seat_number)`
- `review` with `ticket_id UNIQUE`, so only people who attended can leave a review, and only once
- `favoriteevent` with a composite primary key

**Seat styling:**
- Seats have a chair shape (`border-radius: 6px 6px 2px 2px`).
- VIP seats are gold with a glow, taken seats are dimmed with an ×, and selected seats are pink with a pulse.
- Rows are labelled A–Z on both sides, with a maximum of 6 seats per booking.

**Other touches:** a "seats left" progress bar that warns when fewer than 20 remain, a double-sided confetti burst on payment success, a heartbeat animation on the favourite button, and a staff QR scanner using jsQR.

**What we skip:** the vanilla-JS frontend and the boolean `is_agency` role.

## 5. Hi.Events: the organizer and business side

**Event dashboard:**
- Stat boxes (sold, attendees, orders, gross, refunded, views), each showing the % change from the previous period.
- Two area charts, one for sales and one for orders by day.
- A setup checklist for new events.

**Ticket types:**
- Each type is free, paid, donation or tiered.
- Tiered types have several price rows, each with its own sale window and quantity. This is how early-bird pricing works.
- Per-order min/max limits, plus options to hide a type before sales open, after they close, or once it sells out.

**Capacity pools:** a shared limit across several ticket types, e.g. "VIP + GA ≤ 500".

**Promo codes:** FIXED or PERCENTAGE, applied per item or to the whole order, with an optional product list, an expiry date and a usage limit. A code can also unlock hidden tickets.

**Check-in lists:**
- Each list has a time window and a shareable link for door staff.
- A unique index on `(attendee_id, check_in_list_id)` stops the same person checking in twice.
- The scanner has Scan, Search and Stats tabs.

**Order states:**
- `RESERVED` with a `reserved_until` time, then `COMPLETED`, or else `CANCELLED` / `ABANDONED`.
- Payment status and refund status are tracked separately from the order status.
- Reserved stock is calculated live: an order only counts as reserved while `reserved_until > now`. So expired holds free up on their own, with no cleanup job.

**Roles:** ADMIN, ORGANIZER and VIEWER, with per-user permissions (`VIEW_FINANCIALS`, `ISSUE_REFUNDS`, …).

**Reports:** daily sales (with a date series so days with no sales still appear), sales per product, and promo code usage. None of them use window functions. We'll add those for the course's analytics requirement.

**What we skip:** multi-tenant accounts, taxes and fees, affiliates, recurring events, custom questions and webhooks.

---

## What FrontRow takes from each

| Area | From |
|---|---|
| Venue data model: zones with shape paths, seats with x/y | Tickify |
| Two-level zoom, minimap, pick-N-together, no-orphan rule, hover tooltips | Tickify |
| Layout and seat status fetched separately; live seat patches | Tickify |
| Auto-deselect seats someone else takes; race test with 10 parallel requests | QuickTix |
| `version` column + `UNIQUE(event, seat)` + 409 on conflict | QuickTix |
| Idempotent hold keyed by a request id → our `client_request_id` | Tickify |
| Discover page, URL filters, grid/list, Cmd+K, step-bar checkout, amber countdown | Ticket |
| Promo code breakdown, simulated payment outcomes, gate scanner result panel | Ticket |
| Motion toggle + reduced-motion support | Ticket |
| Chair-shaped seats, gold VIP, confetti, reviews tied to a ticket, favourites | Reservita |
| Dashboard stat boxes with % change, area charts, tiers with sale windows | Hi.Events |
| Order states with `reserved_until`, check-in lists with a unique scan | Hi.Events |

## What FrontRow adds on its own

- **Generated venue layouts** for five venue types: stadium bowl (cricket/football), arena concert, theatre, open ground and hall. No hand-drawn SVGs needed.
- **A 3D venue overview** (react-three-fiber) that flies the camera into a stand, plus a "view from your seat" preview.
- **One tier color system** used everywhere: map, legend, ticket, charts.
- **Designed motion:** tickets that tilt and shimmer, a tear-off animation on check-in, and shared timing and easing rules across the app.
- **A Retry Lab** for demoing the safe-retry test cases (new request, same request, changed request).
- **Window-function analytics** on the dashboard: running total, moving average, ranking and LAG.
