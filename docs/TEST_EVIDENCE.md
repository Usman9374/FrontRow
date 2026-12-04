# Test evidence (frontend side)

Which screen proves each test case, how to get there, and what the screenshot should show.

> **Check the numbering against the course brief.** The brief wasn't in the repo, so T04 and T09–T11 are the numbers the brief uses (race test and `client_request_id` retries), and the rest follow the requirement table in [ROADMAP.md §6](ROADMAP.md#6-course-requirement--where-it-lives). If the brief numbers them differently, only the left column needs to change.

Setup: `cd frontend && npm run dev` (mock API), open http://localhost:5173. Demo accounts all use the password `frontrow123`, and the login page has one-click chips. To reset the demo data, run `localStorage.clear()` in the console and reload.

| # | Test case | Role | Steps | Screenshot shows |
|---|---|---|---|---|
| T01 | Login works and each role lands on its own area | all four | `/login`, click each demo chip in turn | Customer → `/events`, organizer → `/studio`, staff → `/gate`, admin → `/admin`. The top nav changes per role. |
| T02 | Bad login is refused with a clear message | guest | `/login`: (a) right email, wrong password; (b) `disabled@frontrow.test`; (c) password `servererror` | (a) "That email and password do not match." under the password field; (b) "This account has been disabled by an admin." under the email field; (c) a server error toast |
| T03 | Restricted action: a role can't open another role's page | staff, organizer | Signed in as staff, open `/studio` and `/admin`; as organizer, open `/admin` | The styled 403 page "This page is for organizer or admin accounts. You're signed in as gate staff." |
| T04 | Concurrency: no double booking under a race | admin | `/dev/retry-lab`, pick an event, run **Race: 10 at once** | 10 parallel `POST /holds` for one seat: exactly **1 × 201** and **9 × 409 SEAT_TAKEN**, seat status before/after, one `HOLD_CREATED` audit row, and the verdict "1 winner, 9 × 409 SEAT_TAKEN" |
| T05 | Add/edit form with validation | organizer | `/studio/events/new`: submit empty, then a past date, then sales ending after the start, then a duplicate title | Inline errors under each field (client side). The duplicate title comes back from the server as a 422 and lands under **Title**. |
| T06 | Search / list screen | anyone | `/events`: type a search, pick a category, city, dates and price, then switch grid/list and reload | Filtered results, with the filters in the URL and still applied after the reload. Also `/studio/events` and `/studio/events/:id/bookings` (search, status/tier filter, CSV export). |
| T07 | Business transaction succeeds end to end | customer | Event → **Pick seats** → choose seats → **Continue to checkout** → fill details → promo `FRONTROW10` → Pay with *Visa (approves)* | Step bar Select → Hold → Pay → Ready, the ticket printing out, then the ticket in `/me/tickets` with a QR. At `/gate` (staff), scanning the code shows ACCEPTED, and scanning again shows DUPLICATE. |
| T08 | A failed transaction leaves nothing behind | customer | Checkout with *Mastercard (bank declines)* | "Payment declined", the seats back on sale on the map, no new row in `/me/bookings`, and a `BOOKING_FAILED` row (no `BOOKING_CONFIRMED`) in `/admin/audit` |
| T09 | New `client_request_id` creates one booking | admin | `/dev/retry-lab`, **New request** | `201`, the booking ref, the seat becomes sold, one `BOOKING_CONFIRMED` audit row with that request id |
| T10 | Same id + same body is a safe retry | admin | **Same id, same body** (after T09). Customer version: checkout with *JazzCash (answer lost)*, wait for "No answer from the server", click **Retry safely**. | `200` with `replayed: true`, still one `BOOKING_CONFIRMED`, plus an `IDEMPOTENT_REPLAY` row. The customer sees "Already booked, here are your tickets". |
| T11 | Same id + changed body is refused | admin | **Same id, changed body** | `409 IDEMPOTENCY_CONFLICT`, nothing new booked, an `IDEMPOTENCY_CONFLICT` audit row |
| T12 | Analytics report visible on the site | organizer | `/studio/reports` (and `/studio` for the dashboard) | All four window-function reports (running total, 7-day moving average, RANK by tier, LAG trend), each with its chart, "what this shows" line and SQL |
| T13 | MongoDB feature: create and read | customer | Open a finished event (e.g. from **Booking history**, status *Attended*) → **Write a review**, then reload | The new review at the top with the updated average and star breakdown. After that the write button is gone and the page says "You have already reviewed this event." (a second POST gets 409 `REVIEW_NOT_ALLOWED`). |

Extra evidence that's useful in the viva:

| What | Where |
|---|---|
| Audit trail (who, what, when, `client_request_id`) | `/admin/audit`, filter by request id or action |
| Event approval workflow | Organizer **Save & submit** → admin `/admin/events` **Approve & publish** → the event appears in `/events` (works with the two roles in separate tabs) |
| Hold expiry | On checkout, run `window.__frontrow.shortenHolds(50)` in the console and reload: the ring turns amber, then the page sends you back to the map |
| Live seat updates | Leave a seat map open: seats change on their own every few seconds. `window.__frontrow.takeSeat(eventId, seatId)` takes a seat you have selected, which shows the toast. |
| Server-side validation shown in the UI | The checkout phone field, a promo code like `SUMMER20` (expired) and the event form's duplicate title all come back from the API and show inline |
| No secrets in the browser | `frontend/.env.example` holds only public `VITE_` URLs |
