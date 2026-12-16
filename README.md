# FrontRow

Event discovery and ticketing, built for IT433 (DB Administration & Management Lab). Pick your exact seat on an interactive cricket stadium, concert arena, theatre or open-ground map, check out safely (no double bookings, safe retries), and get a QR ticket. Organizers run events and see live analytics, staff scan tickets at the gate, admins oversee everything.

The app is React on the frontend, with Oracle (PL/SQL) and MongoDB behind a backend API.

## Docs
- [Roadmap](docs/ROADMAP.md): design system, venue engine, screens and the 6 build phases
- [Research](docs/RESEARCH.md): what we learned from five open-source ticketing projects
- [Backend guide](docs/ORACLE_HANDOFF.md): everything the backend needs: Oracle schema, PL/SQL, MongoDB, every endpoint with its errors, and how to plug it in
- [Test evidence](docs/TEST_EVIDENCE.md): which screen proves each test case (T01–T13)

## Run it

Needs Node 22+ (built on Node 26).

```bash
cd frontend
cp .env.example .env.local   # optional: defaults already use the mock API
npm install
npm run dev                  # http://localhost:5173
```

Other scripts: `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format`.

### Against a real backend

```bash
cd frontend
npm run dev:real             # mocks off; /api is forwarded to http://localhost:4000
```

No backend yet? `npm run stub` starts a tiny one (sign-in and the public event pages) on port 4000, so you can check the wiring. The [backend guide](docs/ORACLE_HANDOFF.md#1-quick-start) explains both, plus how to point a deployed build at the API.

### Environment (`frontend/.env.example`)
| Variable | Meaning |
|---|---|
| `VITE_USE_MOCKS` | `true` (default): Mock Service Worker answers `/api/*` in the browser. `false`: requests go to `VITE_API_URL`. |
| `VITE_API_URL` | Where the API lives when mocks are off. `/api` (the dev server forwards it, no CORS needed) or a full URL like `http://localhost:4000/api`. |
| `VITE_API_PROXY` | Where the dev server forwards `/api` to when `VITE_API_URL=/api`. Default `http://localhost:4000`. |

No secrets ever go in the frontend env: only public `VITE_` URLs.

### Demo accounts
Quick ones, password `111111` (mock API, and the real backend after `npm run db:seed`):

| Role | Email |
|---|---|
| Customer | `usman@gmail.com` |
| Organizer | `organizer@gmail.com` |
| Gate staff | `staff@gmail.com` |
| Admin | `admin@gmail.com` |

The mock API also has `hira@`, `ali@`, `mahnoor@`, `zain@` and `sara@gmail.com` (customers, `111111`).

More organizers, one of each kind (password `111111`, mock and real backend):

| Email | Host | Type |
|---|---|---|
| `venue@gmail.com` | Liberty Arena Group | Venue owner (runs Expo Arena) |
| `sports@gmail.com` | Two Rivers Sports League | Sports league |
| `theatre@gmail.com` | Curtain Call Theatre Co. | Theatre company (one cancelled, refunded show) |
| `campus@gmail.com` | Campus Collective | University society |
| `comedy@gmail.com` | Laugh Lane Comedy | Artist |
| `tech@gmail.com` | DevSummit PK | Company |

Anyone can also sign up as a host: `/register` → **Host events** asks for the organization, its type, phone and city, then opens a short onboarding checklist.

The original accounts still use the password `frontrow123`. The login page has one-click chips for both sets.

| Role | Email | Lands on |
|---|---|---|
| Customer | `customer@frontrow.test` | `/events` |
| Organizer | `organizer@frontrow.test` | `/studio` |
| Gate staff | `staff@frontrow.test` | `/gate` |
| Admin | `admin@frontrow.test` | `/admin` |

Typing `servererror` as the password simulates a 500 (shown as a toast). `disabled@frontrow.test` is a disabled account. `/dev/ui` shows every core component, and `/dev/venues` lets you tweak each venue generator live.

In mock mode the seat map changes on its own every few seconds (other customers holding and buying). To take a specific seat from the browser console: `window.__frontrow.takeSeat(eventId, seatId)`.

To demo several roles side by side, sign in as a different role in each tab. Changes made in one tab, like an admin approving an event, show up in the others. Each tab keeps its own sign-in until it is reloaded; after a reload it takes the most recent one, so for a long demo use a private window or a second browser profile per role.

Bookings, tickets, holds, reviews and the audit log are kept in `localStorage` (`frontrow.mockdb.ledger`), so a refresh keeps your tickets; remove that key to start over. The demo customer already has used tickets for two past events, so a review can be written straight away. Promo codes: `FRONTROW10` (10%), `WELCOME500` (Rs 500 off), `QALANDARS25` (one event only), `SUMMER20` (expired), `EARLYBIRD` (used up). To see the hold countdown turn amber and expire: `window.__frontrow.shortenHolds(50)`, then reload the checkout.

## Photos
Every event has its own real photo from Unsplash (free license), stored in `frontend/public/images/` with credits in `frontend/public/images/CREDITS.md`.

## Status
Phase 1 (foundation and design system) is done: tokens and both themes, motion primitives with a Motion off switch, core components, app shell, MSW mock API, login/register and role guards.

Phase 2 (venue engine, 2D) is done: one `VenueLayout` model with generators for stadium (26k seats), arena, theatre, open ground and hall; a konva seat map at `/events/:id/seats` with zoom-to-stand, minimap, chair-level detail, pick-N-together, the no-orphan rule, a 6-ticket cap, standing-zone quantities and live seat updates.

Phase 3 (3D view and discovery) is done: a three.js venue built from the same layout (raked stands, floodlights, hover tags) that flies into a stand and cross-fades to the 2D map; a "view from your seat" panel; a 3D stadium hero on the landing page; discover filters kept in the URL (search, category, city, dates, price, sort, grid/list, load more); Cmd/Ctrl+K quick search; the event page with the poster growing out of its card, live tier availability and a venue preview; and saved events (`/me/favourites`). 3D is lazy-loaded and skipped when WebGL2 is missing or Motion off is on.

Phase 4 (booking and tickets) is done: "Continue to checkout" holds the seats for 10 minutes (`POST /holds`); `/checkout/:holdId` has the Select → Hold → Pay → Ready step bar, a countdown ring corrected for clock drift that turns amber under a minute and sends you back to the map on expiry, attendee details, promo codes and a simulated payment (approve, decline, or a lost response). One `client_request_id` per checkout is kept in sessionStorage and reused on every retry, so a retry after a timeout shows "already booked, here's your ticket". Success prints the ticket out of a slot with confetti. The wallet (`/me/tickets`) has perforated QR tickets with pointer tilt, VIP foil and add-to-calendar; `/me/bookings` shows history with cancel. Reviews (the MongoDB feature) are on the event page, and `/dev/retry-lab` (admin) runs T09–T11 and the 10-way race.

Phase 5 (organizer, staff and admin) is done: the studio dashboard with count-up stats and charts, the four window-function reports with their SQL, the event create/edit form (poster upload, venue template with a live preview, tier prices, draft → submit for approval), attendee lists with CSV export, the gate scanner (camera with BarcodeDetector or jsQR, manual codes, a full-screen ACCEPTED / DUPLICATE / REJECTED sweep), and admin users, approvals and the audit log.

Organizer side: host sign-up with an organizer profile and payout account (last 4 digits only); a 7-step event wizard (basics and lineup, schedule with multi-day passes and early-bird pricing, venue picker or build-your-own venue with facilities, ticket tiers with caps, perks and guest-list-only tiers, refund policy and fee mode, FAQs and venue rules, photos, review); a hub per event (`/studio/events/:id`) with sales by tier, bookings with full or partial refunds, resend and manual check-in, pause/resume sales, duplicate, cancel-and-refund-everyone, promo codes, guest-list tickets, blocked seats, announcements to ticket holders and the payout; `/studio/payouts`, `/studio/venues`, `/studio/profile`; and a public `/organizers/:id` page. Customers see refunds, the refund policy and organizer messages on `/me/bookings`.

Phase 6 (polish and backend handoff) is done: a bug sweep across every screen (hold expiry, login redirects, sign-out, camera release, stale edit form, multi-tab demos, error states with retry everywhere, mobile layout and the sticky selection bar), the seat-flies-into-the-cart moment, a dev proxy and a stub API for running without the mocks, the final [backend guide](docs/ORACLE_HANDOFF.md) and the [test evidence](docs/TEST_EVIDENCE.md) list.
