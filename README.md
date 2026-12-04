# FrontRow

Event discovery and ticketing, built for IT433 (DB Administration & Management Lab). Pick your exact seat on an interactive cricket stadium, concert arena, theatre or open-ground map, check out safely (no double bookings, safe retries), and get a QR ticket. Organizers run events and see live analytics, staff scan tickets at the gate, admins oversee everything.

The app is React on the frontend, with Oracle (PL/SQL) and MongoDB behind a backend API.

## Docs
- [Roadmap](docs/ROADMAP.md): design system, venue engine, screens and the 6 build phases
- [Research](docs/RESEARCH.md): what we learned from five open-source ticketing projects
- [Backend handoff](docs/ORACLE_HANDOFF.md): draft Oracle tables, PL/SQL and API contract

## Run it

Needs Node 22+ (built on Node 26).

```bash
cd frontend
cp .env.example .env.local   # optional: defaults already use the mock API
npm install
npm run dev                  # http://localhost:5173
```

Other scripts: `npm run build`, `npm run lint`, `npm run format`.

### Environment (`frontend/.env.example`)
| Variable | Meaning |
|---|---|
| `VITE_USE_MOCKS` | `true` (default): Mock Service Worker answers `/api/*` in the browser. `false`: requests go to `VITE_API_URL`. |
| `VITE_API_URL` | The real backend's base URL, e.g. `http://localhost:4000/api`. |

No secrets ever go in the frontend env: only public `VITE_` URLs.

### Demo accounts (mock API only)
All use the password `frontrow123`. The login page has one-click chips for each.

| Role | Email | Lands on |
|---|---|---|
| Customer | `customer@frontrow.test` | `/events` |
| Organizer | `organizer@frontrow.test` | `/studio` |
| Gate staff | `staff@frontrow.test` | `/gate` |
| Admin | `admin@frontrow.test` | `/admin` |

Typing `servererror` as the password simulates a 500 (shown as a toast). `disabled@frontrow.test` is a disabled account. `/dev/ui` shows every core component, and `/dev/venues` lets you tweak each venue generator live.

In mock mode the seat map changes on its own every few seconds (other customers holding and buying). To take a specific seat from the browser console: `window.__frontrow.takeSeat(eventId, seatId)`.

## Status
Phase 1 (foundation and design system) is done: tokens and both themes, motion primitives with a Motion off switch, core components, app shell, MSW mock API, login/register and role guards.

Phase 2 (venue engine, 2D) is done: one `VenueLayout` model with generators for stadium (26k seats), arena, theatre, open ground and hall; a konva seat map at `/events/:id/seats` with zoom-to-stand, minimap, chair-level detail, pick-N-together, the no-orphan rule, a 6-ticket cap, standing-zone quantities and live seat updates.

Phase 3 (3D view and discovery) is done: a three.js venue built from the same layout (raked stands, floodlights, hover tags) that flies into a stand and cross-fades to the 2D map; a "view from your seat" panel; a 3D stadium hero on the landing page; discover filters kept in the URL (search, category, city, dates, price, sort, grid/list, load more); Cmd/Ctrl+K quick search; the event page with the poster growing out of its card, live tier availability and a venue preview; and saved events (`/me/favourites`). 3D is lazy-loaded and skipped when WebGL2 is missing or Motion off is on. Next: phase 4, booking and tickets.
