# ORDORAGO — SaaS Development Blueprint

Nov 2, 2026 · @MIMOU

> Rebuilt by hand from `ORDORAGO — SaaS Development Blueprint.pdf` (17 pages).
> The PDF's two diagrams (system architecture, roadmap) were images and are
> missing here; see [Missing from this copy](#missing-from-this-copy).
> Tables were reconstructed from mangled text extraction: check them against the PDF.

## 1. Product scope

The MVP proves one thing: a restaurant can press READY and every waiting customer
gets alerted, with zero app install. Everything else waits until a pilot restaurant
uses it every service.

| Area | MVP (pilot) | Later |
| --- | --- | --- |
| Customer | Web tracking page, live queue position, pager mode, Android web push, 13 languages (30 by Phase 2) | iOS App Clip + Live Activity, Apple Wallet pass, waiting experience (mini-game, leaderboard, trivia; open question 1) |
| Staff | Order queue, one-tap READY, number keypad, counter screen | Native iPad/iPhone staff app |
| Owner | Branch setup, branding, QR generator, staff invites | Analytics, multi-branch reports, hardware store |
| Integrations | Manual mode only | Public Integration API, first POS connector |
| Business | Free pilot | Stripe billing, plans |

Out of scope for good: ordering, payments for food, menus, loyalty. ORDORAGO only
covers the wait and the handoff.

**Basic mode flow (the default):** the customer scans the counter QR and enters their
number, which creates the order card. Staff never type an order in twice: they only
enter the number and press READY. If no customer connected, nothing is sent and the
order still shows on the counter screen.

**Number rules in Basic mode** (decided 2026-11-02):

- Same branch + same number + same service day = one shared order. Several phones can
  follow it (for example friends at one table).
- The owner sets the number format per branch (a range or a prefix); anything outside it
  is rejected on the Connect screen.
- Once connected, the number shows big at the top with a "Change number" link.
- Typo safety: if an order waits much longer than the branch's typical wait, the page
  shows "Still waiting? Check the number on your receipt."
- Orders expire at the branch's auto-close time.

## 2. Architecture and tech stack

One TypeScript monorepo, one API, one background worker, all hosted in the EU.
Boring, proven tools a solo founder can run with Claude Code.

*Diagram (missing): system architecture — 4 clients, 1 API, 1 worker.*

Clients only talk to the API. The API saves every change to PostgreSQL with an outbox
row; the worker reads the outbox, publishes live updates through Postgres itself and sends
alerts to the push services. (No SMS, ever: decision 34.)

| Layer | Choice |
| --- | --- |
| Repo | pnpm + Turborepo monorepo, TypeScript strict |
| Web apps (customer, staff, owner) | Next.js App Router, Tailwind, next-intl, hosted in an EU region |
| API | Fastify + Zod, REST and Server-Sent Events |
| Worker | Jobs for alerts and reminders, kept in Postgres (decision 66) |
| Database | PostgreSQL (managed, EU region) with Drizzle ORM |
| Queue and pub/sub | Postgres: a `jobs` table and LISTEN / NOTIFY (decisions 66 and 74) |
| iOS | Swift, SwiftUI, ActivityKit (App Clip phase) |
| Push | VAPID web push; APNs with token authentication |
| Billing | Stripe Billing + Stripe Tax |
| Auth | Better Auth with the email code (OTP) plugin and Drizzle adapter; sessions stored in our EU database |
| Email | Resend for sign-in codes and receipts |
| Monitoring | Sentry, uptime checks, status page |

## 3. Data model

Postgres, with every state change written to an append-only event log. Customer data
is minimal: no names, no accounts, no phone numbers (decision 34).

| Table | Key fields | Notes |
| --- | --- | --- |
| organizations | id, name, country, plan, stripe_customer_id, address, website_url, phone, company_number, review_status (pending, approved, rejected), submitted_at, reviewed_at | One per restaurant business. Checked by ORDORAGO before it takes orders (decision 49) |
| branches | id, org_id, name, slug, timezone, default_locale, pickup_text, logo_url, settings (jsonb), stand_printed_at, live_at | Settings: reminder delay, max reminders, auto-close hours, order number format (range or prefix). The two dates feed the setup guide (decision 50) |
| user, session, account, verification | Better Auth tables; `user`: id, email, name, locale | Staff and owners only. Replace the original `users` table (decided 2026-11-02) |
| memberships | user_id, org_id, role (owner, manager, staff), branch_ids | Role-based access |
| orders | id, branch_id, number, service_date, source (customer, staff, pos), status, public_token, created_at, ready_pending_until, ready_at, acknowledged_at, closed_at, collected_at, cancelled_at, ready_cycle, recalled_at, pos_external_id | Unique active (branch_id, number, service_date); one order shared by every phone that connects with that number. `ready_cycle` counts READY commits; `recalled_at` is set by a recall and cleared by the next READY (added 2026-11-03) |
| subscriptions | id, order_id, channel (page, webpush, appclip, liveactivity, sms, wallet), endpoint_encrypted, locale, revoked_at | One row per way to reach the customer |
| notifications | id, order_id, subscription_id, kind (ready, reminder, cancelled, correction), status (requested, provider_accepted, failed), provider_ref, error, cycle, attempt | Never treat provider_accepted as seen. `cycle` is the order's READY cycle the alert belongs to; `attempt` counts provider retries within it (added 2026-11-03) |
| order_events | id, order_id, type, actor (staff id, or device id plus staff PIN id, customer, pos, system), payload, created_at | Audit log and metrics source |
| staff_pins | id, branch_id, display_name, pin_hash (keyed), created_by, removed_at | 4-digit PINs that unlock cancelling on shared tablets (decision 40) |
| invitations | id, org_id, branch_id, email, role, token_hash, invited_by, expires_at, accepted_at, cancelled_at | Owners inviting managers by email (Task 18c); never deleted |
| devices | id, branch_id, name, mode (queue, counter), key_hash, created_by, last_seen_at, revoked_at | Shared tablets and screens (Task 17); never deleted, only revoked |
| outbox | id, order_id, event_id, kind, created_at, processed_at, attempts | Written in the same transaction as the order change and its event; only the worker reads it (added 2026-11-02) |
| qr_codes | id, branch_id, kind (counter, receipt), short_code | Short code resolves to the branch page |
| pos_connections | id, branch_id, provider, credentials_encrypted, status, last_sync_at | Phase 4 |
| api_keys | id, branch_id, hash, scopes, last_used_at | Integration API |

**Order states:** WAITING → READY → COLLECTED, with CANCELLED from any open state
and EXPIRED after the branch's auto-close time. READY can go back to WAITING (recall,
"Not ready yet") until it is COLLECTED. "Acknowledged" is a timestamp on a
READY order, not a separate status, so staff can still mark it collected either way.

**Undo rules** (decided 2026-11-02):

- **READY is held for 3 seconds before it commits.** The staff tap starts an undo window
  ("READY in 3s · Undo"). Only when the window ends does the order become READY, the
  outbox row get written and the customer get alerted. A wrong tap never reaches a customer.
- **COLLECTED → READY** can be undone for 2 minutes. The customer page simply reopens.
- **CANCELLED** has no undo. It is the one staff action with a confirmation dialog, because
  the customer is told immediately.
- **Recall: READY → WAITING** (decided 2026-11-03), any time before COLLECTED, with no
  dialog. It is not the 3-second undo: that window stays, and catches a wrong tap before
  anyone hears about it. Recall is for an order that was announced too early. See §6.

**Order numbers recycle daily.** Match on (branch, number, service date). If staff press
READY on a number nobody connected to, create the order and run the same 3-second
window and commit (`createOrder`, `requestReady`, `commitReady`), so a customer who
connects late still sees it, and the order gets alert cycle 1 like any other.

## 4. Customer web app and the notification cascade

One URL serves every phone: `ordorago.com/r/{branch-short-code}`. On iPhone the same
URL opens the App Clip once it ships; everywhere else it opens the web app.

Screens: Connect, Preparing, READY, Collected, plus Cancelled and "Reconnecting..."
states. The designs live on the ORDORAGO canvas (see `docs/design.md`).

On load, the page detects what the phone can do and offers exactly one option:

1. Running inside the App Clip → nothing to offer; native alerts are already on.
2. PushManager available (Android Chrome, Samsung Internet, Firefox, Edge, Opera) →
   "Turn on alerts", one permission tap.
3. No push (iOS Safari tab, in-app browsers, phones without Google services) →
   "Keep my phone as pager". Since decision 36 the Connect tap asks for notifications
   directly; "Turn on alerts" only returns if that prompt was dismissed (Task 16).

**Pager mode, technically:**

- Screen Wake Lock API to keep the screen on (Chrome, Safari 16.4+, Firefox 126+).
  The silent looping video fallback is left out: every browser in the test matrix has
  the API, and where the phone refuses (Low Power Mode) pager mode still rings while the
  page is open.
- The tap that enables pager mode also unlocks audio, so the READY alarm can play later.
- `navigator.vibrate` on Android where allowed (some phones' settings block it).
- Re-acquire the wake lock and reconnect on every `visibilitychange`; let the screen sleep
  again once the order is collected, cancelled or expired.
- **As built (Task 16):** the card's four states are in `docs/design/customer-states.html`
  frames 1, 2, 2b and 2c; a tap that changes the card settles it in with the "micro"
  motion. Below the card, Preparing reserves an empty, hidden slot for the waiting
  experience (open question 1); it is never shown on READY.

**Live updates:** Server-Sent Events, heartbeat every 25 s. On reconnect, always refetch
the order status before trusting the stream, because Safari suspends connections on a
locked phone.

**Recalled order** (decided 2026-11-03): when staff press "Not ready yet", the lime READY
screen calmly gives way to Preparing (opacity only, no sound, no vibration), with the
message below. The change is announced through the page's `aria-live="polite"` region.
The message stays until READY commits again.

| Key | English (source) | French (draft for the founder's review) |
| --- | --- | --- |
| Recalled message on Preparing | Sorry, it isn't ready yet. Your order needs a little more time. We'll alert you again when it's ready. | Désolé, ce n'est pas encore prêt. Votre commande a besoin d'un peu plus de temps. Nous vous préviendrons à nouveau dès qu'elle sera prête. |
| Correction notification | Small delay on order #{number}, we'll alert you again shortly. | Petit retard pour la commande n° {number}, nous vous préviendrons à nouveau très bientôt. |

`{number}` is an ICU placeholder, never concatenated. Lithuanian goes to the native
speaker with the other pilot strings.

### Languages

The customer app supports every official EU language plus the main visitor and
community languages: 13 at launch, 30 by the end of Phase 2. A language goes live when
ORDORAGO enters a country that needs it, after native review.

**Pilot** (decided 2026-11-02): only lt, fr and en are fully reviewed and live. The other
10 launch languages ship as machine drafts behind a per-language feature flag, switched
on after native review.

| Group | Languages | When |
| --- | --- | --- |
| Launch (13) | Lithuanian, French, English, Russian, Polish, Ukrainian, Arabic, Spanish, Portuguese, German, Italian, Latvian, Estonian | Pilot and Baltic expansion |
| Remaining EU official (12) | Bulgarian, Croatian, Czech, Danish, Dutch, Finnish, Greek, Hungarian, Romanian, Slovak, Slovenian, Swedish | When entering each country |
| Other European and community (5) | Norwegian, Catalan, Turkish, Belarusian, Chinese (Simplified) | Phase 2 |
| On request | Irish, Maltese, France's regional languages (Breton, Occitan, Alsatian, Basque, Corsican) | Per restaurant |

Scripts to support: Latin, Cyrillic (Russian, Ukrainian, Belarusian, Bulgarian), Greek,
Arabic (right-to-left) and Han.

On-request languages are a brand gesture, not a usability need: their speakers also
read English or French.

Arabic: write the interface in Modern Standard Arabic with short, simple phrases.
Maghrebi Darija is mostly spoken, not written, so it is a poor fit for interface text.

What this changes in the build:

- **Detection:** match the browser's language list against the supported set; fall back
  to the branch's default. The switcher is a searchable list of native names (Lietuvių,
  Français, Deutsch, Русский, العربية, ...), with the branch's top 3 as quick buttons.
- **Right-to-left:** set `dir` per language and use CSS logical properties everywhere
  (`margin-inline-start`, not `margin-left`). Keep order numbers left-to-right inside
  `<bdi>`. Mirror directional icons.
- **Fonts:** Outfit covers Latin only. Fall back to Inter for Cyrillic and Greek, Noto Sans
  Arabic and Noto Sans SC, loading only the active language's font. Check that Outfit
  renders Central and Eastern European letters (for example ą, č, ė, ł, ő, ř, ș) before
  launch. *(The PDF's exact letter list was lost in extraction.)*
- **Plurals and grammar:** store strings in ICU message format. Many of these languages
  have several plural forms, so "5 minutes" can't be built by concatenation.
- **Translation workflow:** machine translation as the first draft, then a native speaker
  reviews every language before it ships. About 80 customer strings per language.
- **Notifications:** sent in the language saved on the subscription. Keep alert text
  short: lock screens cut long titles.
- **Staff interface:** Lithuanian, French, English, Russian, Polish, Ukrainian and Arabic
  at launch, plus the main language of each new country.
- **QR stand:** headline in the local language, plus a line saying the page is available
  in 30 languages.

**Performance budget:** first load under 100 KB of JavaScript, usable on a slow 4G
connection inside a food court.

**Customer page, as built (2026-11-09):** `/r/[code]` is a route handler that sends
server-rendered HTML with one inline script, without the Next.js runtime (decision 31).
The server only reads the branch's public details, cached for a minute; the phone itself
connects, reads its order and opens the live stream, so the API's limits apply per phone.
The order token is kept in the phone's local storage for a day (no cookie, nothing in the
address), so reopening the page resumes the order. Languages are the branch's languages
that are live; the choice is remembered in the same cookie as the rest of the site. The
Expired screen does not name the branch's closing time yet: the public API does not
expose it (Task 19). The alert card ("Turn on alerts", "Keep my phone as pager") arrives
with Tasks 15 and 16; until then the page says "This page updates live. Keep it open."

## 5. Staff dashboard and owner settings

The staff test: mark an order READY in under 3 seconds, while doing something else,
without reading instructions.

- **Order queue** (tablet landscape, desktop): three columns, Waiting · Ready · On the
  way. Each card shows the big number, minutes since it started or became ready, and
  one action button for its state. No detail page needed to act.
- **Number keypad:** a large always-visible keypad. Type `34`, press READY. That is the
  whole Basic-mode workflow.
- **Staff phone layout:** one column, bottom navigation with Orders, Ready, History;
  large buttons; quick search by number.
- **Counter screen mode:** a full-screen view for a TV or spare tablet that shows READY
  numbers in lime. It also covers customers with no phone.
- **Order QR screen** (decision 56): a tablet facing the customer shows the QR code of their
  own new order. The code carries a random ticket kept in the database for 15 minutes; the first
  scan creates the order (or joins the open one with that number), later scans of the same
  code join it. Nothing enters the queue before a scan.
- **Always visible:** branch name and a live connection indicator. If the connection
  drops, show it in red and queue the taps until it returns.
- **Undo:** READY waits 3 seconds before it commits ("READY in 3s · Undo"), so a wrong
  tap never alerts anyone; Collected can be undone for 2 minutes; Cancel has no undo and
  is the only action with a confirmation dialog (§3). Marking the wrong order READY is
  the most likely staff mistake.
- **Not ready yet:** READY and On the way cards also carry a smaller "Not ready yet"
  button (recall, §6). No dialog. The card goes back to Waiting with a "Recalled" tag
  until READY is pressed again.
- **Shared tablet login:** the owner signs the tablet in once; staff switch with a 4-digit
  PIN. No personal emails needed for part-time staff.

Owner settings:

- **Branches:** name, logo, pickup text ("Collect at the counter"), languages, opening
  hours, order number format (range or prefix).
- **Notifications:** reminder delay and maximum reminders, auto-close time.
- **QR codes:** download printable counter stands as PDF.
- **Team:** invite managers by email, create staff PINs.
- **Billing:** plan, invoices, payment method through the Stripe customer portal.

## 6. Real-time and notification engine

A READY tap must never get lost: write it to the database first, then fan out from a queue.

The READY pipeline:

1. Staff taps READY → a 3-second undo window starts on the server (see "The READY undo
   window" below). When it ends without an undo, the order changes to READY and the
   `order_events` and outbox rows are written in the same transaction.
2. A worker picks up the outbox row and publishes on the branch's channel, which pushes the
   change to every open customer page and staff screen over SSE.
3. The worker creates one notification job per active subscription: web push (VAPID),
   App Clip alert (APNs), Live Activity update (APNs, push type `liveactivity`).
4. Each job records `requested`, then `provider_accepted` or `failed` with the
   provider's error.
5. A delayed reminder job is scheduled for the branch's reminder delay.

**The READY undo window** (decided 2026-11-02): the server holds it.

- The staff tap calls `POST /v1/orders/{id}/ready`. The server stores
  `ready_pending_until = now + 3 s` on the order. This is a field, not a status: the order
  stays WAITING.
- A delayed job (a row in `jobs`) scheduled for `ready_pending_until` commits READY in one transaction
  (status change + `order_events` row + outbox row), only if the pending field is still set.
- Undo is `POST /v1/orders/{id}/undo`, which clears the field. If it arrives after the
  commit, it is rejected and the staff screen shows "Already sent".
- Every staff screen and tablet shows Undo on the number until the server's window is over.
  Customer endpoints and the counter screen never see the pending state.
- Offline tablet: the tap is queued on the device, and the window starts when the server
  receives it.
- Tests: commit after 3 s, undo inside the window, undo arriving late, two tablets tapping
  the same order, worker restart during the window.
- **Safety net** (built 2026-11-05): every 10 s a sweep job commits any pending READY whose
  window ended more than 5 s ago. Normally it finds nothing; it covers a job that was never booked.
  A job that runs early (clock skew) is put back until the window ends.

**The outbox reader** (built 2026-11-05): each row is handled inside the transaction that
marks it processed, so a crash before the commit means it is handled again. Delivery is at
least once, so every handler is idempotent (deterministic job ids). Rows of one order are
handled oldest first, one at a time (a READY never overtakes its recall); different orders
run in parallel across workers (`FOR UPDATE SKIP LOCKED`). A failing row is retried with
doubling waits up to 5 minutes and holds back only its own order's later rows.

**Recall ("Not ready yet")** (decided 2026-11-03):

- Staff call `POST /v1/orders/{id}/recall`. Any member of the order's branch may do it
  (staff, manager, owner), checked by branch; never a customer, never another branch.
  The handler takes the branch from the order row in the database, never from the
  request, and checks it against the caller's memberships (owners and managers with
  organization-wide access included). An order in another branch answers 404, so order
  ids are not revealed. The state machine also refuses any actor that is not staff.
- Allowed only on a READY order (including "On the way", and READY again after an undone
  COLLECTED). Refused on WAITING, including during the 3-second window, where undo is the
  action, and on COLLECTED, CANCELLED or EXPIRED orders.
- One transaction: the order goes back to WAITING, `ready_at` and `acknowledged_at` are
  cleared, `recalled_at` is set, plus a `ready_recalled` event (actor = the staff user,
  payload = the cycle it takes back) and an `order.recalled` outbox row.
- **Alert cycles.** Each READY commit increments `orders.ready_cycle` and records the
  cycle in its `ready` event. Every notification carries its cycle, so the READY after a
  recall is cycle 2 and its alerts are new, not duplicates.
- **The worker on `order.recalled`:** cancels every pending reminder for the order;
  pushes the change over SSE (customer pages switch to Preparing, the number leaves the
  counter screen, staff cards move back to Waiting); updates the Live Activity back to
  preparing (Phase 3); then sends a `correction` notification only to the subscriptions
  whose `ready` notification for that cycle reached `provider_accepted`. A channel whose
  READY alert failed, or never went out, gets nothing.
- **Stale jobs.** Before sending any READY alert or reminder, the worker checks that the
  order is still READY and that its `ready_cycle` equals the job's cycle. Before sending a
  correction, it checks that the order is still WAITING with `recalled_at` set and the
  same `ready_cycle`, so a late or retried correction never lands after the next READY
  alert. If staff recall before the READY alert went out, nothing is sent: no READY alert
  and no correction.
- Tests (state machine and database, Task 4b): recall before and after acknowledge,
  recall then READY again (cycle 2, second alert key differs), recall refused after
  COLLECTED, CANCELLED, EXPIRED and on WAITING, concurrent recall and collect.
  Worker tests (Phase 1): reminders cancelled on recall, correction only to channels
  that got that cycle's READY alert, stale READY alert dropped after a quick recall,
  cycle-1 correction dropped once cycle 2 is READY. API tests (Phase 1): recall by a
  member of another branch answers 404, by a customer token is impossible.

**Reminder rules:** a reminder fires only if the order is still READY, not acknowledged,
and still in the same cycle. Maximum reminders per order comes from branch settings,
starting at 1 reminder after about 2 minutes and 1 more after 5. Acknowledge, collect,
cancel or recall cancels all pending reminders.

**Idempotency:** each job has a unique key (order, subscription, channel, kind, cycle,
attempt), so a retry or a double tap never sends two alerts, while the READY after a
recall still does.

**Cleanup:** web push 404/410 and APNs "unregistered" responses revoke the subscription.
When an order closes, end its Live Activity and delete push endpoints and phone
numbers within 24 hours.

**Separate facts, never merged:** `notification_requested`, `provider_accepted`,
`tracking_page_opened`, `customer_acknowledged`, `order_collected`. A provider
accepting a push is not proof anyone saw it.

**Live updates, as built (2026-11-09):**

- One channel per branch (Postgres LISTEN / NOTIFY). A message names the order and the kind of change, never
  order data; the API re-reads the order and builds each stream's own view.
- Changes customers see come from the outbox: the worker publishes each row it handles.
  Changes only staff see (a new order, the pending READY, its undo) write no outbox row;
  the API publishes them after its transaction, marked for staff, and customer streams
  drop them before reading anything (decision 30).
- Every stream sends the current state first, then changes; a heartbeat comment every
  25 s; a 100-second lifetime on the live server (15 minutes elsewhere), after which the browser reconnects (and staff sign-in is
  checked again). If the API's own listener reconnects, every stream rebuilds its
  view from the database, since messages may have been lost meanwhile.
- Customer stream (`event: order`): the same view as `GET /v1/public/orders/{token}`,
  sent only when it changed. A queue change (an order becomes READY, is recalled,
  cancelled or expires) refreshes the queue position of every open phone at the branch,
  loaded in one pass. A cancelled or expired order sends `event: end` and closes; a
  collected one stays open for its 2-minute undo, then ends. Opening the stream of a
  finished order answers 204, which stops the browser from reconnecting. 60 opens a
  minute per client address.
- Staff stream: `event: queue` with the open queue, then `event: order` with the staff
  view of each changed order (the pending countdown and closed orders included). Signed
  in, branch access checked like the other staff endpoints (404 otherwise). The counter
  screen will get its own view without the pending state (Task 18).

**Targets:** alert requested within 2 s after the undo window ends, at the 95th
percentile; open pages updated within 1 s after the undo window ends.

## 7. API specification

REST over JSON, versioned under `/v1`, OpenAPI spec generated from code. Public
endpoints use the order's unguessable `public_token`; staff endpoints use session auth;
integrations use API keys.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| GET | `/r/{short_code}` | Customer | QR entry: the web app's customer page (`apps/web`), which calls the public API |
| GET | `/v1/public/branches/{code}` | Customer | Branding, languages, pickup text, number format (`code` = the counter QR short code) |
| POST | `/v1/public/branches/{code}/connect` | Customer | Body: number, or the ticket from an order QR screen (410 `ticket_expired` when too old). Returns order token and status |
| GET | `/v1/public/orders/{token}` | Customer | Current status |
| GET | `/v1/public/orders/{token}/stream` | Customer | SSE live updates |
| POST | `/v1/public/orders/{token}/subscriptions` | Customer, App Clip | Register web push, APNs or Live Activity token |
| POST | `/v1/public/orders/{token}/acknowledge` | Customer | "I'm coming" |
| GET | `/v1/branches/{id}/orders` | Staff | Active queue |
| POST | `/v1/branches/{id}/orders` | Staff | Create by number, optionally as READY |
| POST | `/v1/orders/{id}/ready` | Staff | Mark READY |
| POST | `/v1/orders/{id}/collected` | Staff | Close the order |
| POST | `/v1/orders/{id}/cancel` | Staff | Cancel with a reason code (out_of_stock, kitchen_closed, order_problem, other), translated on the customer page |
| POST | `/v1/orders/{id}/undo` | Staff | Cancel a pending READY (3 s window) or reopen a COLLECTED order (2 min) |
| POST | `/v1/orders/{id}/not-collected` | Staff (any member of the order's branch) | "The customer never came": closes a READY order as EXPIRED (decision 87). 409 `not_ready` or `order_closed` otherwise |
| POST | `/v1/orders/{id}/recall` | Staff (any member of the order's branch) | "Not ready yet": READY back to WAITING, before COLLECTED. 409 `not_ready` or `order_closed` otherwise |
| GET | `/v1/branches/{id}/stream` | Staff | SSE for queue and counter screen |
| POST | `/v1/branches/{id}/order-qr` (also `/hide`, `/next`) | Staff | Shows a number's QR code on the order QR screen, hides it, or skips an automatic number |
| GET | `/v1/device/order-qr` | Order QR screen | SSE: the number and ticket on offer, and the last scan |
| GET | `/v1/branches/{id}/history` | Staff, owner | Closed orders, filters |
| GET | `/v1/branches/{id}/stats` | Owner | Pickup metrics |
| POST | `/v1/integrations/orders` | API key | POS creates or updates an order |
| POST | `/v1/webhooks/stripe` | Stripe | Billing events |

**Staff order endpoints, as built (2026-11-09):**

- Access is checked by branch from the order's own row (owners on every branch of their
  organization, managers and staff on their assigned branches). Another branch's order, or
  one that does not exist, answers 404.
- Responses carry the staff view of an order (status, `readyPendingUntil`, `onTheWay`,
  `recalled`, times) and never the customer's `public_token`.
- Create by number: the number is checked against the branch's format (400
  `number_out_of_format`) and belongs to the branch's local day; an open order with the same
  number is returned as is (200), a new one is 201.
- `ready` answers 202 with `readyPendingUntil` and schedules the commit job. A second tap
  inside the window is 409 `ready_already_pending` with the same `readyPendingUntil`. If
  the job cannot be booked the tap still stands and the sweep commits it a few seconds late.
- `undo` undoes a pending READY, or a COLLECTED order within 2 minutes; late is 409
  `already_sent` or `undo_window_closed`. `cancel` requires `{ confirmed: true, reason }`
  with one of the four reason codes. Every refusal by the state machine is 409 with its code.

**Public customer endpoints, as built (2026-11-09):**

- Branches are reached by their counter QR short code (8 characters, no 0/o or 1/l/i),
  created with the branch. The slug is internal. A malformed or unknown code or token
  answers 404, with no lookup for a malformed one.
- The customer view is `number`, `status`, `acknowledged`, `recalled`, `queuePosition`
  (orders opened earlier today at the branch that are still waiting; null when not waiting
  or while the recall message shows), `cancelReason` (the code, translated on the page)
  and the branch's public details. Never the pending READY, ids, the token or anything
  about staff.
- Limits, per client address: connect 30 a minute (a room on one Wi-Fi can still
  connect), status 300 a minute, "I'm coming" 60 a minute. Not per token: the token in the
  path is chosen by the caller, so cycling made-up tokens would escape a per-token limit. A second "I'm coming" from
  another phone on the same shared order is accepted and changes nothing.
- The order token is redacted from request paths in the logs.
- By design (rule 11), anyone who types an open number gets that shared order and can tap
  "I'm coming". Staff screens show "On the way" as a hint, never as proof of who is coming.
- Rate limits are counted in the database, so every copy of the server shares them.

Rules for every endpoint: rate limits per IP and per token, validation with a shared
schema library, consistent error format `{code, message}`, and every write emits an
`order_events` row.

## 8. iOS App Clip and Live Activity

The App Clip is what makes iPhones buzz without an install. It ships inside a full app,
so make that full app the staff app for iPhone and iPad: it gives the parent app a real
purpose for App Store review.

Targets in one Xcode project (Swift, SwiftUI):

- **ORDORAGO (full app):** staff queue, keypad, READY button, using the same staff API.
- **ORDORAGO Clip (App Clip):** Connect, Preparing, READY, Collected screens, using the
  public API.
- **Widget extension:** the Live Activity for the Lock Screen and Dynamic Island.

**Invocation:** register `ordorago.com/r/` as an App Clip experience, with associated
domains for `appclips:ordorago.com`. Camera, Code Scanner and NFC tags open the App
Clip card; Android and other browsers open the web app from the same URL.

**Notifications without a prompt:** set the App Clip's ephemeral notification permission
in its Info.plist. iOS grants up to 8 hours of notifications after launch, unless the user
turns it off on the App Clip card. Register the APNs device token through the
subscriptions endpoint.

**Live Activity:** start it after the customer connects, send its push token to the server,
and update it with APNs pushes of type `liveactivity` on each status change. End it
when the order is collected or cancelled.

**Size:** keep the App Clip small, with no large images or heavy dependencies. Apple's
limit depends on the iOS version, so check the current rule in App Store Connect before
release.

**Fallback:** if the customer disabled App Clip notifications, the App Clip offers pager
mode, like the web app.

## 9. POS integrations

Build the public Integration API first, then one POS connector chosen by what pilot
restaurants actually use. Never build integrations speculatively.

**Integration API (Premium):** a POS or kiosk calls `POST /v1/integrations/orders` with
an external order ID, the printed number and a status. ORDORAGO returns a tracking
URL to print as a QR on the receipt, so the customer connects with no typing.

Connector pattern for each POS:

1. OAuth or API-key connection set up by the owner in settings.
2. Webhook or polling listener for new orders and "ready" status changes.
3. Mapping table from POS order IDs to ORDORAGO orders.
4. Health check and alert to the owner when the connection breaks; manual mode keeps
   working.

**Which POS first:** open question. Ask every pilot restaurant which POS and kiosk they
run, then pick the most common one in Lithuania and in France.

## 10. Security, privacy and GDPR

Collect almost nothing about customers, host everything in the EU, and delete what you
do collect within 24 hours. That makes GDPR simple and is a selling point.

**Data minimization:**

- No customer accounts, names or emails.
- Push endpoints and phone numbers are encrypted at the application level and deleted
  within 24 hours of the order closing.
- Notifications never show order contents, only the number and pickup place.
- **Public token:** generated by the database layer only (128 random bits, base64url,
  22 characters); no caller can choose it.

**Audit log (`order_events`) and retention** (decided 2026-11-03):

- Payloads never contain personal data: no emails, names, phone numbers, push endpoints
  or user agents. Each event type has a strict allowlist of fields
  (`@ordorago/shared/orders` → `parseOrderEventPayload`), checked by the database writer
  before every insert; a payload with any other field rolls the whole transaction back.
  Staff appear only as their user id.
- Cancellation reasons are a fixed list of codes, never free text.
- **Retention: 24 months.** Events older than that are deleted by the daily retention job
  (`purgeExpiredOrderEvents`), the only code allowed to delete them. Rows are otherwise
  append-only, enforced by a database trigger: UPDATE is always rejected, and DELETE only
  inside the retention job's transaction and only for rows past 24 months.

**Hosting and vendors:** EU regions only for database, API, queues, logs and analytics.
Keep a public sub-processor list and sign data processing agreements with each vendor.

**Legal documents:** privacy notice on the customer page in every supported language;
terms of service and a data processing agreement for restaurants. Whether ORDORAGO
acts as processor or controller for customer data is an open question for a lawyer.

**Cookies:** the customer page stores only the order token, which is strictly necessary,
so no consent banner. Customer analytics are server-side and cookieless.

**Application security:**

- Staff login by a 6-digit code sent by email (Better Auth, sessions in our database);
  optional two-factor for owners; PIN switching on shared tablets.
- **Sign-in codes** (decided 2026-12-14, decision 48; replaced the magic links of
  2026-11-03): 6 digits, valid 10 minutes, single use, 5 wrong tries per code, stored only
  as an HMAC under the server secret. Limits: 3 codes per email address per 15 minutes,
  10 checks per address per hour, 5 sends and 5 checks per IP per minute. Only the web
  app's origin may ask for or send a code, and the session token never appears in a
  response body.
- Role checks on every staff endpoint, enforced by branch.
- Public tokens are random 128-bit values; rate limits block number guessing on the
  connect endpoint.
- Content Security Policy, secure cookies, secrets in the hosting provider's secret store,
  POS credentials encrypted.
- Daily backups with point-in-time recovery; a restore drill before launch.

**Accessibility:** target WCAG 2.2 AA on every screen, including screen reader
announcements for READY.

## 11. Plans, billing and multi-branch

Charge per branch per month through Stripe Billing. Prices are
open until pilot restaurants tell you what pagers cost them today.

| Plan | Includes | Price |
| --- | --- | --- |
| Basic | Web tracking, pager mode, web push, counter screen, QR stands PDF, 1 branch | [PRICE / branch / month] |
| Pro | Basic + iOS App Clip and Live Activity, analytics, custom branding | [PRICE / branch / month] |
| Integration | Pro + Integration API, POS connector, receipt QR | [PRICE] + setup fee |

Billing mechanics:

- Stripe Checkout for sign-up, Stripe customer portal for invoices and card changes.
- Stripe Tax for EU VAT, collecting VAT IDs from business customers.
- Free trial with no card for the first pilot wave.
- Plan limits checked in the API (branches, features), not only in the interface.
- Hardware (QR stands, NFC tags, tablets) sold as one-off Stripe products later.

**Multi-branch:** one organization owns many branches; managers can be limited to
specific branches; reports roll up across branches for the owner.

## 12. Infrastructure, DevOps, monitoring

Managed services in EU regions, one monorepo, automatic deploys. A solo founder should
operate zero servers by hand.

**Hosting, as built (2026-12-26, decision 74):** Supabase in Frankfurt runs the database and
the server (the API and the worker as two Edge Functions); Vercel (`fra1`) runs the web app and
the small front door that gives the API its address on our own domain. Web and API share the
domain so the sign-in cookie works (decision 33). Setup and releases: `docs/production.md`.

**Environments:** local and production. Every pull request gets a preview deploy of
the web apps.

**CI (GitHub Actions):** type check, lint, unit and integration tests, database migration
check, then deploy on merge to `main`. iOS builds through Xcode Cloud once the App
Clip phase starts.

**Monitoring:**

- Error tracking with Sentry on web, API, worker and iOS.
- Uptime checks on the API, the SSE endpoint and the notification worker every minute.
- Alert when the queue backs up or the push failure rate jumps.
- A public status page restaurants can check during service.

**Operations:** feature flags for new channels, so the App Clip can be switched on per
branch; database migrations only through the ORM's migration tool; structured logs with
order IDs but no personal data.

## 13. Metrics and analytics

The number that sells ORDORAGO is READY-to-collection time, measured before and after
in the same restaurants. Every metric below is computed from `order_events`, so no
extra tracking code is needed.

| Metric | Why it matters |
| --- | --- |
| READY → collected time | The core outcome restaurants pay for. Measured from the last READY, so a recalled first READY does not count |
| Recalls per branch | How often READY is pressed too early; shown to owners so they can coach the team |
| QR scan → connected rate | Entry friction on the Connect screen |
| Time to connect | Unnecessary steps |
| READY → acknowledged rate | Whether customers respond to alerts |
| Alert opt-in rate by channel | Whether the cascade works per device |
| Delivery failures and duplicates by channel | Reliability |
| Staff taps per order | Extra work the product adds |
| Support requests per branch | Operational simplicity |

**Owner dashboard (Pro):** average READY-to-collected time, orders per hour, busiest
hours, acknowledgment rate, all per branch and compared week over week.

**Pilot method:** record pickup times for one week without ORDORAGO, then two weeks
with it, at similar hours and volumes. That comparison becomes your first sales case study.

## 14. Roadmap

Ship a pilot-ready MVP in about 8 weeks and only start the App Clip once real
restaurants use the web version every day. The week counts are estimates for one
founder working with Claude Code.

Roadmap: 5 phases, 3 gates (supplied by the founder on 2026-11-02, replacing the
PDF's diagram).

| Phase | Weeks | Scope |
| --- | --- | --- |
| 0 Foundations | 1–2 | Monorepo, CI, auth, database, branch setup |
| 1 MVP | 3–8 | Customer web app, staff queue, live updates, pager mode + web push, counter screen |
| **Gate "pilot-ready"** | | The full flow works on every device in the test matrix (§15) |
| 2 Pilot | 9–12 | 3–5 restaurants in LT and FR, before/after pickup data, Stripe |
| **Gate "real usage"** | | 3 restaurants use it every service for 2 weeks |
| 3 iOS | 13–20 | Staff app, App Clip, Live Activity |
| **Gate "App Store"** | | Review passed |
| 4 Scale | 21+ | Integration API, first POS, analytics, Wallet pass |

Each gate must be passed before the next phase starts. If the pilot gate fails, fix the
product with the same restaurants instead of moving on to iOS.

Phase 0 is done (2026-11-04). Phase 1 plan: `docs/plans/2026-11-04-phase-1-mvp.md`.

Phase 0 tasks, as first listed:

- Create the monorepo and CI pipeline
- Set up the local database and Redis (Docker Compose); EU hosting accounts wait until
  staging (§12)
- Build magic-link login, organizations, branches and roles
- Load the brand tokens and the three languages into the shared package
- Write the order state machine with its tests

## 15. Testing and launch checklist

Test on real phones in a real restaurant before any paid launch. Emulators will not show
you a locked iPhone dropping its connection.

**Automated tests:**

- Unit tests on the order state machine and reminder rules.
- API integration tests for every endpoint, including permissions per role.
- End-to-end tests (Playwright) for Connect → READY → I'm coming → Collected, and the
  staff keypad flow.
- Load test on SSE and the READY pipeline at food-court volume.

**Device matrix, tested by hand:**

| Device | Browser or mode | What to check |
| --- | --- | --- |
| iPhone, recent iOS | Safari, Chrome, App Clip | Reconnect after lock, pager mode, App Clip alerts |
| iPhone, older iOS | Safari | Fallbacks still work |
| Android | Chrome, Samsung Internet, Firefox | Web push, vibration, permission flow |
| Huawei without Google services | Default browser | Pager mode |
| Any phone | Instagram or Facebook in-app browser | Pager mode |

**Usability tests:** 5 customers who never saw the product, given only a QR and a number;
staff marking orders READY while busy.

**Launch checklist:**

- [ ] EU trademark filed, domains and handles secured
- [ ] Privacy notice, terms and data processing agreement published
- [ ] Status page, alerts and on-call phone set up
- [ ] Printed QR stands and a one-page staff guide per pilot restaurant
- [ ] Backup restore tested
- [ ] App Store review passed (App Clip phase)
- [ ] Baseline pickup times recorded before go-live

## 16. Master prompt for Claude Code

Superseded by `CLAUDE.md` at the repo root, which carries the same stack and
non-negotiable rules.

## 17. Company, tax and selling across Europe

ORDORAGO runs as an MB registered in Lithuania, selling B2B subscriptions to
restaurants anywhere in the EU. The tax figures below are 2026 rules as reported by the
sources linked in the PDF (links not carried over); confirm each one with a Lithuanian
accountant before you register.

- **The MB (mažoji bendrija):** founders must be natural persons, up to 10 of them, and
  there is no minimum share capital. It is a limited-liability company with lighter accounting.
- **Corporate income tax in 2026:** the standard rate rose to 17%, and small businesses
  with revenue under €300,000 pay 7%. Newly registered small companies can pay 0% for
  an initial period, but sources disagree on whether that covers one or two tax periods.
  Open question for the accountant.
- **VAT:** the registration threshold is €45,000 of taxable sales. A 2026 draft law
  proposes raising it to €60,000. Selling to restaurants in other EU countries is a B2B
  service: invoice without Lithuanian VAT, the customer accounts for VAT in their own
  country (reverse charge), and report those sales on the EU sales report. You will likely
  need a Lithuanian VAT number from your first cross-border sale, even below the
  threshold. Confirm with the accountant.
- **Paying yourself:** MB members take money out as payouts for personal needs, taxed
  differently from a salary. Personal income tax rules changed in 2026, so have the
  accountant set this up from day one.
- **Residence permit:** if you live in Lithuania on a non-EU residence permit, for example
  for studies, confirm with the Migration Department that it allows you to own and run an
  MB and receive payouts before you register.

What selling across Europe changes in the product:

- **Billing:** Stripe Tax collects each customer's VAT ID, checks it in VIES and applies the
  reverse charge automatically; invoices carry the reverse-charge note.
- **Currency:** EUR everywhere at launch; add PLN, CZK, HUF, RON, SEK and DKK when
  entering those markets.
- **Contracts:** terms of service and the data processing agreement under Lithuanian law,
  translated for each market.
- **Local rules per country:** language laws such as France's Toubon law, the European
  Accessibility Act, and a privacy notice in the local language.
- **Support:** email support in English plus the local language, covering Central and
  Eastern European time zones.
- **Market order:** pilot in Lithuania and France, then Latvia and Estonia, then the next
  country chosen by pilot results and inbound demand.

Customer, staff and owner research, plus the waiting-experience ideas: `docs/ux.md`.

## Missing from this copy

- **System architecture diagram** (section 2). The prose under it describes the flow.
- **Roadmap diagram** (section 14): replaced by the founder's table.
- **Source links** in section 17.
