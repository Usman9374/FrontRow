# FrontRow roadmap

FrontRow is an event discovery and ticketing platform. Customers find an event, pick their exact seat on an interactive venue map (a cricket stadium, a concert arena, a theatre or an open ground) and get a QR ticket. Organizers run events and watch sales, staff scan tickets at the gate, and admins keep an eye on everything.

This is our IT433 semester project. The split is:
- **Frontend (this roadmap):** the whole React app, built against a mock API so it works end to end on its own.
- **Backend (done last, by a teammate):** Oracle schema, PL/SQL, MongoDB and the real API. See [ORACLE_HANDOFF.md](ORACLE_HANDOFF.md).

Background research on the five reference projects is in [RESEARCH.md](RESEARCH.md).

---

## 0. How we work through this

- **Six phases.** Each one ends with an app that runs and is committed. Don't start a phase until the previous one's "done when" list is ticked.
- **One phase per Claude session.** Start each session with: *"read docs/ROADMAP.md and do phase N"*. That keeps the context small and saves usage. A big phase (2 and 4) can be split across two sessions at the marked halfway point.
- **Commits** are small, lowercase and plain: `add seat tooltip`, `fix zoom jumping on wheel`, `wire up hold countdown`. Push to `main` at the end of each working block.
- **No copying code** from the reference repos. Ideas only (see the license note in RESEARCH.md).
- **The frontend never talks to Oracle or MongoDB.** Everything goes through `/api/*`. In dev, MSW (Mock Service Worker) answers those calls. Later the teammate's backend answers them instead.

---

## 1. Stack

| Concern | Choice | Why |
|---|---|---|
| Framework | React 19 + Vite + TypeScript | fast dev server, typed API contract |
| Styling | Tailwind v4 + our own CSS variables (tokens) | full control over the look; shadcn/Radix used only as unstyled building blocks (dialogs, popovers, tabs) |
| UI motion | `motion` (Framer Motion) | layout animations, shared-element transitions, springs |
| Hero / timelines | GSAP (only where a scripted timeline is needed) | landing hero, ticket tear |
| 2D seat map | `konva` + `react-konva` | canvas that handles thousands of seats smoothly |
| 3D venue | `three` + `@react-three/fiber` + `@react-three/drei` | stadium overview, camera fly-in, view from your seat |
| Server state | TanStack Query | caching, retries, loading states |
| Client state | zustand | seat selection, cart/hold, auth session, settings |
| Routing | react-router 7 | nested layouts per role |
| Forms | react-hook-form + zod | the same zod schemas give client-side validation messages |
| Charts | recharts | organizer analytics |
| QR | `qrcode.react` to draw, `BarcodeDetector` with a `jsqr` fallback to scan | |
| Mock backend | MSW + an in-memory store | the full app works before the real backend exists |
| Smooth scroll | `lenis` (landing and discover pages only) | |
| Fonts | Bricolage Grotesque (display), Geist (UI), JetBrains Mono (seat labels, codes, money) | |

Pin exact versions in `package.json` when installing. Don't use `^latest`.

### Folder layout

```
frontend/
  src/
    app/            router, layouts, providers, route guards
    pages/          one folder per screen (discover, event, checkout, wallet, studio, gate, admin, auth)
    features/
      venue/        layout model, generators, 2D map (konva), 3D view (r3f), legend, tooltips
      booking/      selection store, hold, countdown, checkout steps, retry lab
      tickets/      ticket card, QR, wallet
      analytics/    chart components + report cards
      reviews/      the MongoDB-backed reviews feature
    components/     shared UI: buttons, inputs, cards, dialogs, toasts, skeletons
    motion/         motion tokens + reusable animated primitives
    api/            typed client, endpoint functions, zod schemas for responses
    mocks/          MSW handlers, in-memory db, seed data
    styles/         tokens.css, globals.css
  .env.example
backend/            (teammate, later)
oracle/             (teammate, later: numbered SQL scripts)
mongo/              (teammate, later: seed JSON + mongosh CRUD script)
docs/
```

---

## 2. Design system

### Feel
"Stadium at night." A dark, deep base with floodlight whites and saturated tier colors that glow on the map. Light mode is a full theme too, not an afterthought. The UI should feel like a premium sports or music app, not an admin template:
- big confident type
- real depth (layered shadows, blur, 3D)
- motion that explains what happened

### Color tokens (`styles/tokens.css`)

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#07080C` | `#F6F5F1` | page |
| `--surface` | `#10131A` | `#FFFFFF` | cards, panels |
| `--surface-2` | `#171B25` | `#EFEDE6` | raised / hover |
| `--line` | `#252A36` | `#DEDAD0` | borders |
| `--ink` | `#F4F1E8` | `#14161C` | main text |
| `--ink-dim` | `#9AA0AE` | `#5C6170` | secondary text |
| `--brand` | `#FF5A36` | `#E5431F` | primary actions, brand flare |
| `--ok` / `--warn` / `--err` | `#3DDC97` / `#FFB020` / `#FF4D6A` | darker variants | status |

### Tier colors (same everywhere: map, legend, ticket, chart series)

| Tier | Token | Hex (dark) | Typical use |
|---|---|---|---|
| Platinum / VIP | `--tier-vip` | `#E9C46A` gold | VIP boxes, pavilion, front-row concert |
| Premium | `--tier-premium` | `#9B7BFF` violet | best stands, lower bowl centre |
| Enclosure | `--tier-enclosure` | `#FF7A9A` rose | named cricket enclosures |
| Standard | `--tier-standard` | `#2EC4B6` teal | regular seated stands |
| General | `--tier-general` | `#4D8DFF` blue | upper tier / cheapest seated |
| Standing / GA | `--tier-ga` | `#FF8A3D` coral | pit, floor, open ground |

Accessible seats get a ♿ glyph on top of their tier color, not a separate color.

### Seat states (drawn on top of the tier color)

| State | Look |
|---|---|
| available | tier color fill, soft inner glow |
| hovered | scales to 1.15, white 1px ring, tooltip |
| selected | white fill, tier-colored ring, slow glow pulse |
| held by someone else | tier color at 35% with moving diagonal stripes |
| sold | `--line` gray, 40% opacity, small × |
| blocked | cross-hatched, no hover |
| not allowed for this pick (orphan / not adjacent) | dims to 28% while hovering a group |

### Type
- Display: Bricolage Grotesque, tight tracking, used big (56–96px heroes, 32–40px page titles).
- UI: Geist, 14–16px.
- Mono: JetBrains Mono, for seat labels (`B-14`), booking codes, prices and countdowns. Tabular numbers everywhere money or time is shown.

### Motion rules (`motion/tokens.ts`)
These rules are written once and used everywhere, so the motion feels designed rather than random.

| Name | Value | Used for |
|---|---|---|
| `fast` | 120ms | hover, press |
| `base` | 220ms | small state changes |
| `slow` | 420ms | panels, page enter |
| `epic` | 900–1400ms | camera fly-in, ticket reveal |
| `ease-out` | `cubic-bezier(.2,.7,.2,1)` | most enters |
| `ease-in-out` | `cubic-bezier(.65,0,.35,1)` | camera moves |
| `spring-pop` | stiffness 420, damping 24 | selection, success tick |
| `spring-soft` | stiffness 180, damping 26 | cards, drawers |
| stagger | 40–70ms per item, max 8 items | lists, grids |

Rules:
- Things animate **from where they came from**. A seat you pick flies into the cart, and an event card expands into the event page (shared layout).
- Never animate just to decorate. Every motion should explain a change.
- `prefers-reduced-motion` and the in-app **Motion off** switch replace movement with simple fades, and skip 3D camera flights.

### Signature moments (the "wow" list)
1. **Landing hero:** a slowly rotating 3D stadium at dusk, with floodlights flickering on as you scroll.
2. **Event card → event page:** the poster expands into the page header (shared layout transition).
3. **3D stand fly-in:** you click a stand and the camera swoops in, then the map cross-fades to the 2D seat view.
4. **Seat pick:** the seat pops, a small ghost of it arcs into the cart, and the total counts up.
5. **View from your seat:** a 3D preview from that exact seat looking at the pitch or stage.
6. **Hold countdown:** a thin ring around the timer drains, then pulses amber under 60s.
7. **Booking success:** the ticket prints out of a slot, confetti in the tier color, and a haptic-style shake on the QR.
8. **Wallet tickets:** perforated stubs, tilt following the pointer, and a holographic foil sheen on VIP.
9. **Gate scan:** a full-screen green or red sweep, and the ticket stub tears off on a successful check-in.
10. **Dashboard:** numbers count up and charts draw in left to right.

---

## 3. Venue engine (the core of the project)

### One layout model for every venue

```ts
type VenueKind = 'stadium' | 'arena' | 'theatre' | 'ground' | 'hall';

interface VenueLayout {
  id: string; name: string; kind: VenueKind;
  bounds: { w: number; h: number };
  assets: Asset[];        // pitch, field, stage, screen, entrances (not sellable)
  zones: Zone[];          // stands, blocks, floor areas
}
interface Asset { id: string; kind: 'pitch'|'field'|'stage'|'screen'|'gate'|'label'; path: string; label?: string }
interface Zone {
  id: string; name: string;          // "Imran Khan Enclosure", "Floor Pit"
  tier: TierKey;                     // drives color + price
  path: string;                      // SVG path of the zone outline
  standing: boolean;                 // true = GA, no seats, capacity only
  capacity: number;
  level?: 1 | 2 | 3;                 // lower/upper tier (used by 3D)
  rows: Row[];                       // empty when standing
}
interface Row  { label: string; seats: Seat[] }
interface Seat { id: string; label: string; x: number; y: number; col: number; accessible?: boolean }
```

Live status is a separate small object, `Record<seatId, 'available'|'held'|'sold'|'blocked'>`. The layout is fetched once; status is fetched often and patched live.

This model maps straight onto Oracle tables (`VENUES → ZONES → SEATS`) and gives the teammate a natural **hierarchical query** (venue → zone → row → seat) for the course's recursion requirement.

### Five generators (`features/venue/generators/*`)
Each one takes a few parameters and outputs a `VenueLayout`, so organizers pick a template and tweak it instead of drawing anything.

| Kind | Parameters | What it produces |
|---|---|---|
| **stadium** | field shape (oval for cricket, rect for football), number of stands, gaps between stands, tiers (1–2), rows per tier, seat spacing, which stands are VIP / enclosure | stands as **ring segments** around the field. Seats are placed on arcs (`x = cx + r·cosθ`, `y = cy + r·sinθ`), and each row's radius grows by the row spacing. Pavilion boxes are drawn as small rectangles. |
| **arena** | stage width, standing pit depth, GA floor size, wrap angle of seated stands | stage at the top, a **standing pit** and **GA floor** in front (standing zones), and seated stands in a horseshoe around them |
| **theatre** | sections (orchestra/mezzanine/balcony), rows each, fan angle, aisle positions | curved rows fanning out from the stage, aisles left as gaps |
| **ground** | polygon zones (drawn or preset), capacity each | standing zones only, quantity picker instead of seats |
| **hall** | rows × cols, aisles, or round tables (seats per table) | flat rows or table clusters, optional GA |

Seed data includes at least one of each:
- a cricket stadium (≈ 25–30k seats, 8 stands, 2 tiers)
- an arena concert
- a theatre
- an open-air festival ground
- a university hall

### 2D map (react-konva), behaviour
- **Zoomed out:** zones are drawn as filled shapes in their tier color, labelled with the name, "N left" and "from Rs X". Hover lifts and brightens a zone. Clicking zooms to fit it.
- **Zoomed in (past about 1.5×):** the seat layer mounts and zones stop catching clicks. Seats are chair-shaped (rounded top) when zoomed in close, and dots in between.
- **Navigation:** wheel and pinch zoom toward the cursor, drag to pan, plus +/−/fit buttons. Zooming is tweened, never a jump.
- **Minimap** in the corner, with a draggable viewport rectangle.
- **Legend** of tiers with prices and live availability counts. Clicking a tier highlights its zones.
- **Pick N together (1–6):** hovering previews a run of N adjacent free seats. Seats that can't be part of a valid pick dim.
- **No-orphan rule:** a pick that would strand one empty seat is refused, with a tooltip explaining why.
- **Live updates:** the mock pushes seat changes every few seconds. A seat someone else takes flashes and, if you had it selected, drops out of your selection with a toast.
- **Standing zones:** clicking opens a quantity stepper with a live capacity bar instead of seats.
- **Performance:** memoized seat nodes, `perfectDrawEnabled=false`, `listening=false` on layers that don't need hit-testing, and seats only drawn for zones in view.

### 3D view (react-three-fiber)
- Built from the **same `VenueLayout`**: each zone's outline is extruded into a raked stand (height grows with row count, upper tiers sit higher and further out), colored by tier. The pitch or stage is a textured plane. Floodlight towers and soft fog give depth.
- **Overview:** a slow idle orbit. Hover raises and outlines a stand and shows its name, price and "N left".
- **Fly-in:** clicking a stand moves the camera (`epic` duration) to look into it, then cross-fades to the 2D map zoomed on that zone.
- **View from your seat:** after a seat is picked, a small 3D panel puts the camera at that seat's `(x, y, height for its row)` looking at the pitch or stage centre.
- **Fallback:** on low-power devices (no WebGL2, or the Motion off switch) we skip 3D and open the 2D map directly. 3D is loaded lazily, so pages that don't use it don't download it.

---

## 4. Screens and routes

| Route | Who | Screen | Notes |
|---|---|---|---|
| `/` | everyone | Landing | 3D stadium hero, featured events, categories, how-it-works |
| `/events` | everyone | Discover (search/list) | search, category, city, date, price filters kept in the URL; grid/list toggle; skeletons; Cmd+K quick search |
| `/events/:id` | everyone | Event detail | poster header (shared transition), info, tier price table, venue preview, reviews |
| `/events/:id/seats` | customer | Seat selection | 3D overview, then the 2D map, selection drawer, legend |
| `/checkout/:holdId` | customer | Checkout (**business transaction**) | step bar: Select → Hold → Pay → Ready, countdown, promo code, summary |
| `/me/tickets`, `/me/tickets/:id` | customer | Ticket wallet | QR tickets, perforated stubs |
| `/me/bookings` | customer | Booking history | status chips, cancel (within the allowed window) |
| `/me/favourites` | customer | Saved events | |
| `/login`, `/register` | everyone | Auth | role comes from the account; demo account chips for the viva |
| `/studio` | organizer | Dashboard | stat boxes, charts, upcoming events |
| `/studio/events` | organizer | My events (search/list) | |
| `/studio/events/new`, `/studio/events/:id/edit` | organizer | **Add/edit form** | details, poster, venue template, tier prices, sale window |
| `/studio/events/:id/bookings` | organizer | Bookings & attendees | filter, export CSV |
| `/studio/reports` | organizer | Analytics | the 4 window-function reports |
| `/gate`, `/gate/:eventId` | staff | Scanner | camera + manual code, result sweep, recent scans |
| `/admin`, `/admin/users`, `/admin/events`, `/admin/audit` | admin | Admin | users and roles, event approvals, audit trail |
| `/dev/venues` | dev/admin | Venue playground | tweak generator parameters live |
| `/dev/retry-lab` | admin | Retry Lab | fire new, same and changed requests for T09–T11 |

**Route guards:** each role layout checks the session's role. A wrong role sees a styled 403 page; the course wants a "restricted action" test, and this gives us one.

---

## 5. Mock API (MSW): the contract the real backend must match

- `VITE_USE_MOCKS=true` starts MSW. `false` sends requests to `VITE_API_URL`, which is the teammate's backend.
- The in-memory store **behaves like the Oracle rules** so the demo is honest:
  - seat holds expire (`hold_until`)
  - `UNIQUE(event, seat)` is enforced
  - a `version` check returns `409` on conflict
  - `client_request_id` handling: same id + same body returns the saved result; same id + a different body returns `409 IDEMPOTENCY_CONFLICT`
  - a failed booking leaves nothing behind and adds no success audit row
- Every response is parsed with zod in `api/`. When the real backend lands, a contract mismatch fails loudly in dev.
- Errors use one shape: `{ error: { code, message, field? } }`. The UI shows `message` in a toast and `field` errors inline.
- The full endpoint list is in [ORACLE_HANDOFF.md](ORACLE_HANDOFF.md#api-contract).

---

## 6. Course requirement → where it lives

| Requirement (brief §) | Where in the app | Phase |
|---|---|---|
| Login + 2 roles with different access | `/login`, 4 roles, guarded layouts, 403 page | 1 |
| Dashboard screen | `/studio`, `/admin` | 5 |
| Search/list screen | `/events`, `/studio/events`, `/studio/events/:id/bookings` | 3, 5 |
| Add/edit form with validation | `/studio/events/new` + edit | 5 |
| Business transaction page | seat selection + `/checkout` | 2, 4 |
| Success + error messages | toasts, inline field errors, error pages | 1 → 6 |
| ≥ 1 analytics report visible on site | `/studio/reports` (all 4) + dashboard charts | 5 |
| Critical action calls PL/SQL via backend | `POST /api/bookings` → `sp_book_seats` | 4 (mock), backend later |
| `client_request_id` + retries (T09–T11) | checkout + `/dev/retry-lab` | 4 |
| MongoDB create/read feature on site | reviews on the event page | 4 |
| No secrets in the browser, `.env.example` | `frontend/.env.example`, only `VITE_` URLs | 1 |
| Server-side validation shown in UI | API error codes mapped to field errors | 4, 6 |
| APEX, indexes, backup, RAC, SQL scripts | teammate (not in frontend) | backend |

---

## 7. The six phases

### Phase 1: Foundation and design system
**Goal:** an empty app that already looks and moves like FrontRow, with login and roles working on the mock.

Build:
- Vite + React + TS scaffold in `frontend/`, with ESLint and Prettier, path aliases and exact dependency versions.
- `tokens.css` (both themes, tier palette), fonts, global styles, theme toggle saved to localStorage.
- `motion/` tokens and primitives: `<Reveal>`, `<Stagger>`, `<PageTransition>`, `<PressableButton>`, `<CountUp>`, plus the reduced-motion / Motion off switch.
- Core components: Button, Input, Select, Dialog, Drawer, Tabs, Toast, Skeleton, Badge, TierChip, EmptyState, ErrorState.
- App shell: top nav that changes per role, a mobile bottom bar, and 403/404 pages.
- MSW set up with the in-memory db and seed data (users for all 4 roles, ~20 events across categories, venue stubs).
- Typed API client + zod schemas for auth and events.
- `/login` and `/register` (react-hook-form + zod, server errors shown inline), demo account chips, session in zustand, route guards.
- `.env.example` (`VITE_API_URL`, `VITE_USE_MOCKS`).

Done when:
- [x] `npm run dev` shows the shell in dark and light, and both look finished.
- [x] Logging in as each role lands on the right home. Visiting another role's route shows 403.
- [x] Bad login shows a field error; a server error shows a toast.
- [x] Motion off and reduced-motion both work.

Size: one session.

### Phase 2: Venue engine (2D)
**Goal:** the seat map is the best part of the app.

Build:
- `VenueLayout` types + the 5 generators + seed venues (the cricket stadium first).
- react-konva map: zone layer, zoom-to-zone, seat layer at the zoom threshold, wheel/pinch/drag, +/−/fit, tweened zoom, minimap.
- Seat rendering with every state from §2, chair shape when zoomed in close, accessible glyph.
- Legend with prices and live counts; click a tier to highlight it.
- Tooltips: seat (label, row, tier, price), group pick (labels + total), refusal reason; zone (N left, from price).
- Selection store: pick N together, no-orphan rule, a max of 6 per order, selection drawer with a running total.
- Standing-zone quantity stepper with a capacity bar.
- Mock live updates (random holds/sales every few seconds) with flash + auto-deselect + toast.
- `/dev/venues` playground to tweak generator parameters live.

*Halfway point if splitting:* generators + static rendering + zoom first, then selection rules, live updates and the playground.

Done when:
- [x] All 5 venue kinds render correctly and look intentional, not like a grid.
- [x] A 25k+ seat stadium pans and zooms smoothly.
- [x] Orphan and adjacency rules work, with clear tooltips.
- [x] A live update on a selected seat removes it and tells the user.

Size: one big session, or two.

### Phase 3: 3D view and discovery
**Goal:** the "wow" first impression, and finding events.

Build:
- R3F venue built from `VenueLayout` (extruded stands, tier materials, pitch/stage, floodlights, fog), idle orbit, hover highlight.
- Camera fly-in to a stand, then a cross-fade to the 2D map on that zone.
- "View from your seat" panel.
- Lazy loading + WebGL capability check + fallback straight to 2D.
- Landing page: 3D hero, featured rail, category tiles, how-it-works, footer.
- Discover page: URL-driven filters (search, category, city, date range, price), sort, grid/list toggle, skeletons, empty state, pagination or infinite scroll.
- Cmd/Ctrl+K quick search.
- Event detail: poster shared-layout transition from the card, info, tier price table, mini venue preview, "Pick seats" CTA.
- Favourites (heart with a pop animation), `/me/favourites`.

Done when:
- [x] Card → detail → seats feels like one continuous motion.
- [x] 3D works on a normal laptop, and the fallback works with 3D disabled.
- [x] Filters survive a page refresh (they're in the URL).

Size: one session.

### Phase 4: Booking flow and tickets
**Goal:** the core business transaction, done safely, plus the MongoDB web feature.

Build:
- `POST /holds`: hold the selected seats for 10 minutes. The countdown ring is corrected for clock drift and turns amber under 60s. Expiry releases the seats and sends you back to the map.
- Checkout step bar **Select → Hold → Pay → Ready**: attendee details, promo code (PERCENT/FIXED, with a breakdown), simulated payment with outcomes (success / decline / timeout).
- **`client_request_id`:**
  - a UUID created when checkout starts and kept in sessionStorage
  - every submit and retry of that checkout reuses it
  - a changed basket gets a new one
  - this is sent to `POST /bookings`
- Mock behaviour exactly as in §5. The UI shows "already booked, here's your ticket" for a duplicate, and a clear error for a conflict.
- Success screen with the ticket print-out animation + confetti in the tier color.
- Ticket wallet + ticket detail: perforated stub, QR (the payload includes the ticket code; the rotating code is a stretch goal), tilt + VIP foil, add-to-calendar.
- Booking history with status chips and cancel (with confirm). Cancelling frees the seats on the map.
- **Reviews (the MongoDB feature):** on the event page, attendees with a used or past ticket can post a rating and comment; everyone can read them. `POST/GET /api/events/:id/reviews`.
- **Retry Lab** (`/dev/retry-lab`): buttons to send (a) a new request, (b) the same id with the same body, (c) the same id with a changed body, and (d) 10 parallel requests for one seat. It shows each response, the seat status before and after, and the audit rows. These are our screenshots for T09–T11 and T04.

*Halfway point if splitting:* holds + checkout + idempotency + success first, then wallet, history, reviews and the Retry Lab.

Done when:
- [x] A full booking from the event card to a ticket in the wallet works.
- [x] T09/T10/T11 behave as the brief says in the Retry Lab, and the race test gives exactly 1 winner.
- [x] A declined payment leaves no booking and no held seats behind.
- [x] Reviews can be written and read.

Size: one big session, or two.

### Phase 5: Organizer, staff and admin
**Goal:** the business side, plus analytics visible on the website.

Build:
- `/studio` dashboard: stat boxes (tickets sold, revenue, occupancy %, check-ins) with % change, a sales area chart, an upcoming-events list, count-up numbers and draw-in charts.
- `/studio/reports`, one card per course report, each with the chart and a "what this shows" line (the SQL lives in the teammate's analytics file):
  1. **Running total:** cumulative revenue per event over time.
  2. **Moving window:** 7-day moving average of daily tickets sold.
  3. **Partitioned ranking:** top tiers/zones by revenue within each event (`RANK() OVER (PARTITION BY event …)`).
  4. **LAG/LEAD trend:** day-over-day change in bookings with an up/down indicator.
- Event create/edit form: details, poster upload (preview), category, date/time, venue template + generator parameters with a live mini preview, tier prices per zone, sale window, max per order. Full zod validation and server error mapping. Draft → submit for approval.
- Bookings & attendees list for an event: search, filter by status/tier, CSV export.
- `/gate` staff scanner: event picker, camera scan (`BarcodeDetector` with a jsQR fallback) + manual code, a full-screen ACCEPTED / DUPLICATE / REJECTED sweep, the stub-tear animation, and a recent-scans list. A second scan of the same ticket shows DUPLICATE.
- `/admin`: platform stats, users table (change role, deactivate), event approval queue, audit-log viewer (who, what, when, `client_request_id`).

Done when:
- [ ] All 4 analytics reports render from mock data shaped like the Oracle query output.
- [ ] Create → approve → publish → book → scan works across roles.
- [ ] Staff cannot open `/studio` or `/admin`, and an organizer cannot open `/admin` (403).

Size: one session.

### Phase 6: Polish and backend handoff
**Goal:** demo-ready, and easy for the teammate to plug in.

Build:
- Finalise `docs/ORACLE_HANDOFF.md` (every endpoint, request/response JSON, error codes, the PL/SQL each one calls).
- Make sure the `VITE_USE_MOCKS=false` path works against a stub server.
- Walk through every screen:
  - loading, empty and error states
  - field-level validation
  - long-text and overflow
  - mobile layout (including the map with touch)
  - keyboard navigation and focus rings
  - colour contrast in both themes
- Performance pass: route-level code splitting, lazy 3D, image sizes, seat map frame rate.
- `README.md` with setup and run order. A `docs/TEST_EVIDENCE.md` checklist of which screen or screenshot proves T01–T13 from the brief.
- Final look pass on the signature moments in §2.

Done when:
- [ ] A fresh clone runs with `npm i && npm run dev` from the README alone.
- [ ] Every T01–T13 case has a screen to screenshot (frontend side).
- [ ] The teammate can point the app at a real backend by changing `.env`.

Size: one session.

---

## 8. After phase 6 (teammate)
Oracle scripts, PL/SQL, the real API (Node/Express + `node-oracledb` + MongoDB driver, or whatever they prefer, as long as it matches the contract), APEX page, indexes and plans, backup/restore, HA/RAC diagram. Starting point: [ORACLE_HANDOFF.md](ORACLE_HANDOFF.md).
