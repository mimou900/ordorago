# Open questions

Decisions needed before or during the build. When one is answered, move it to
"Decided" with the answer and date, and update the doc it affects.

## Open

1. **Waiting experience ("I'm bored")** (raised 2026-11-17): the founder wants something
   to keep customers on the page while they wait (blueprint §2 lists "mini-game,
   leaderboard, trivia" for later). Task 16 reserves its place: an empty, hidden slot below
   the alert card on Preparing (`data-slot="waiting-extras"`). To decide before building:
   what goes there (a mini-game, trivia, the restaurant's menu or story, loyalty), who
   supplies the content, and whether restaurants can switch it off. Constraints already
   fixed by the rules: it loads on demand outside the 100 KB budget, it is one tap away and
   never automatic, it never covers or delays READY (READY's takeover removes it), it
   follows the motion rules, and it collects no personal data.

## Decided

### Setup

1. **Lovable** (2026-11-02): not used for ORDORAGO. The `AGENTS.md` note in the parent
   folder belongs to another project; ignore it here. Stack stays Next.js + Fastify monorepo.
2. **Docs** (2026-11-02): the founder will replace `blueprint.md` and `ux.md` with clean
   Markdown exports. The hand-rebuilt versions stay until then.
3. **Roadmap** (2026-11-02): replaces the missing diagram. See `docs/blueprint.md` §14.
   - Phase 0 Foundations, weeks 1–2: monorepo, CI, auth, database, branch setup
   - Phase 1 MVP, weeks 3–8: customer web app, staff queue, live updates, pager mode +
     web push, counter screen
   - Gate "pilot-ready": the full flow works on every device in the test matrix
   - Phase 2 Pilot, weeks 9–12: 3–5 restaurants in LT and FR, before/after pickup data,
     Stripe, SMS
   - Gate "real usage": 3 restaurants use it every service for 2 weeks
   - Phase 3 iOS, weeks 13–20: staff app, App Clip, Live Activity
   - Gate "App Store": review passed
   - Phase 4 Scale, week 21+: Integration API, first POS, analytics, Wallet pass
4. **Folder and repo** (2026-11-02): rename the folder to `ordorago`, `git init`, private
   GitHub repo created with `gh`.
5. **Hosting** (2026-11-02): not needed until staging. Shortlist, all EU regions: Vercel
   (web), Fly.io (API + worker), Neon (Postgres), Upstash (Redis). Decide at the end of
   Phase 1.

### Product rules

6. **Lime** (2026-11-02): the UX rule wins. Lime only ever means READY: the READY screen,
   its "I'm coming" button, the counter screen numbers and the logo's last O. Primary
   buttons everywhere else are Pearl on Ink. CLAUDE.md rule 8 and the Connect design updated.
7. **Preparing screen** (2026-11-02): the docs win. Add queue position, "You're next", the
   pager mode / "Text me" fallback card and a mute button; the main button moves to the
   bottom, full width. `docs/design.md` updated.
8. **Staff designs** (2026-11-02): design the queue, keypad, counter screen and owner
   settings from `docs/ux.md`, as HTML mockups in `docs/design/`, shown to the founder
   before building them.
9. **Number collisions in Basic mode** (2026-11-02):
   - Same branch + same number + same service day = one shared order. Several phones can
     follow it (for example friends at one table).
   - The owner sets the number format per branch (range or prefix); anything outside it
     is rejected.
   - The connected number shows big at the top with a "Change number" link.
   - Typo safety: if an order waits much longer than the branch's typical wait, show
     "Still waiting? Check the number on your receipt."
   - Orders expire at the branch's auto-close time.
10. **"On the way"** (2026-11-02): status READY with `acknowledged_at` set. Confirmed.
11. **Pilot languages** (2026-11-02): only lt, fr and en are fully reviewed and live. The
    other 10 ship as machine drafts behind a feature flag, switched on per language after
    native review.

### Dependencies (approved)

12. **Auth, email, push** (2026-11-02): Resend for email. Better Auth with its magic-link
    plugin and Drizzle adapter, so sessions stay in our EU database. `web-push` for web
    push. Anything else is listed in the Phase 0 plan for approval.

### Phase 0 plan

15. **Repo** (2026-11-02): keep `mimou900/ordorago`; the empty `ordrago` repo is dropped.
16. **Phase 0 plan** (2026-11-02): approved with all listed packages and the three data
    model additions (outbox table, Better Auth tables replacing `users`, `number_format` in
    branch settings).
17. **Undo** (2026-11-02): READY is held for a 3-second undo window and only then commits
    and alerts; latency target becomes "alert requested within 2 s after the undo window
    ends". COLLECTED → READY can be undone for 2 minutes. CANCELLED has no undo and gets a
    confirmation dialog.
18. **Branches** (2026-11-02): one short branch per task (`task/1-monorepo`, …), merged into
    `main` by pull request once CI passes.

19. **Where the READY undo window lives** (2026-11-02): on the server. `POST
    /v1/orders/{id}/ready` sets `ready_pending_until = now + 3 s` (a field; the order stays
    WAITING). A delayed job commits READY in one transaction only if the field is
    still set. `POST /v1/orders/{id}/undo` clears it; an undo after the commit is rejected
    and staff see "Already sent". Staff screens show the countdown from the server's
    timestamp; customer endpoints and the counter screen never see the pending state.
    Offline taps queue on the tablet and the window starts when the server receives them.
    Tests: commit after 3 s, undo inside the window, late undo, two tablets on one order,
    worker restart during the window. See `docs/blueprint.md` §6.

20. **`orders.closed_at`** (2026-11-02): added. Set when an order reaches COLLECTED,
    CANCELLED or EXPIRED, cleared if COLLECTED is undone. The 24-hour cleanup of push
    endpoints and phone numbers counts from it.

21. **Public token** (2026-11-03): `insertOrder` generates it (128-bit, base64url) and
    never accepts one from the caller.
22. **Audit log and GDPR** (2026-11-03): event payloads are allowlisted per event type and
    never hold personal data; cancel reasons are fixed codes, not free text; events are kept
    24 months, then deleted by the retention job, the only path allowed to delete them.
    See `docs/blueprint.md` §10.
23. **Independent security reviews** (2026-11-03): any task touching auth, roles, tokens,
    public endpoints or payments (from Task 6) gets `/security-review` from a fresh session
    or sub-agent that did not write the code, and the PR says which one.

24. **Magic-link hardening** (2026-11-03): confirmation page before sign-in (GET shows,
    POST signs in), 15-minute single-use links, 3 links per email per 15 minutes on top of
    the per-IP limit. `pnpm db:reset` wipes and reseeds the local dev database only.
25. **Email translations** (2026-11-03): the founder reviews French; Lithuanian goes to a
    native speaker before the pilot.
26. **Owner web app** (2026-11-03): owners see "location", never "branch" (the data model
    keeps `branch`). The pickup text is stored as a full phrase ("Collect it at the
    counter"), never assembled from parts. Inputs and other controls use a Control border
    token (#737889, 3:1 on Ink, WCAG 1.4.11). The interface language comes from a cookie,
    then the browser, then English; there are no language prefixes in URLs.
27. **Magic-link confirmation page** (2026-11-03): the link carries `lang` so the page opens
    in the language the owner signed in with, and it sends `Referrer-Policy: same-origin`
    (with `no-referrer` browsers post `Origin: null`, which the origin check refuses). This assumes the API and web app stay on different
    origins; serving both from one origin needs this revisited.
28. **Recall a READY order** (2026-11-03): "Not ready yet" takes READY back to WAITING
    until COLLECTED, with no dialog, separate from the 3-second undo. Any member of the
    order's branch may recall. Each READY commit starts a new alert cycle
    (`orders.ready_cycle`, `notifications.cycle` in the idempotency key), so the next
    READY alerts again. `recalled_at` drives the staff "Recalled" tag and the customer's
    "needs a little more time" message. A `correction` notification goes only to channels
    that got that cycle's READY alert; a recall before the alert went out sends nothing.
    READY-to-collected counts from the last READY; recalls are counted per branch.
29. **Staff, counter and customer-state mockups** (2026-11-04): approved as drawn in
    `docs/design/staff-and-counter.html` and `docs/design/customer-states.html`. On staff
    screens lime marks only the READY state (the dot on Ready cards, the walking dot on
    "On the way"); staff buttons are never lime. The 3-second window is drawn on the card
    with the server's countdown and an Undo. Ready cards stack Collected over a full-width
    "Not ready yet". Cancel sits behind "More", asks for a PIN only when the tablet does not
    know who is working, then the four fixed reasons. Counter-screen numbers sit on
    separate tiles, oldest first. "Text me when ready" waits for SMS (Phase 2).
30. **Live updates** (2026-11-09): a live message names only the order that changed; the
    API re-reads it and sends each stream its own view, so a customer stream can only
    ever carry the customer view. Changes customers see come from the outbox (the worker
    publishes each row). Changes only staff see (a new order, the pending READY, its undo)
    still write no outbox row, as before; the API publishes them itself after its
    transaction, marked for staff, and customer streams drop them before any read. If
    such a publish is lost, tablets catch up at their next snapshot (on reconnect, at the
    latest after the 15-minute stream lifetime). Every stream sends the current state
    first; a finished order answers 204 so the browser stops reconnecting.
31. **Light customer page** (2026-11-09): Next.js and React's own runtime is 128 KB of
    gzipped JavaScript, so no React page can meet the 100 KB budget. The founder chose a
    light page: `/r/[code]` is a Next.js route handler that sends server-rendered HTML and
    one inline script (about 8 KB gzipped) instead of React. The screens are written once,
    as functions used by the server for the first paint and by the browser for every
    change. next-intl messages stay the only source of text: the browser gets the
    `customer` messages of its language and a small ICU formatter that tests check
    against next-intl, message by message. The page carries a Content-Security-Policy
    that allows only its own script and style, by hash. Fonts are the same Outfit and
    Inter files `next/font` self-hosts, served from `/fonts`. Staff and owner screens
    keep React.
32. **Staging now** (2026-11-09): HTTPS for the real-phone checks comes from a staging
    environment, set up now rather than at the end of Phase 1: Vercel (web), Fly.io (API
    and worker), Neon (Postgres), Upstash (Redis), all in EU regions. The founder creates
    the four accounts; the configuration is the next small task, before the device run.
33. **Staging layout** (2026-11-09): the founder's own domain. The web app is
    `staging.<domain>` (Vercel) and the API `api.staging.<domain>` (Fly.io), so the API's
    sign-in cookie is shared with the web app through `COOKIE_DOMAIN`, which must be exactly
    the web app's host (still HttpOnly, SameSite=Lax). Production will follow the same
    shape (`app.<domain>` and `api.app.<domain>`), never the bare domain; free `*.vercel.app` and `*.fly.dev` addresses would be different sites
    and the staff sign-in would break. One Fly app runs the API and the worker as two
    processes from one image; migrations run as Fly's release step; the API and the worker
    deploy after CI passes on `main`, the web app through Vercel's Git integration. One API
    machine only: rate limits are kept in memory. Steps: `docs/staging.md`.
34. **No SMS, ever** (2026-11-10): the founder rules out SMS in every phase: no "Text me
    when ready", no SMS fallback, no SMS billing. Wherever the blueprint, the UX doc or the
    pricing mention SMS, that is superseded; the docs are cleaned up when Tasks 15 and 16
    are re-planned. Phone numbers are therefore never collected.
35. **READY must reach iPhones** (2026-11-10): the first staging test on an iPhone got
    no update, no sound and nothing when locked. The founder's direction: every case counts,
    and the iPhone must sound, vibrate where possible and alert on the lock screen until the
    customer presses "I'm coming". Consequences:
    - On the page, the READY chime repeats until "I'm coming", Collected, a recall or the
      mute button, instead of playing once (supersedes "one READY alert" for the page).
    - The page never relies on the live stream alone: when the stream goes quiet it checks
      the status itself.
    - Tricks for a locked iPhone without an install (a server audio stream that switches to
      the alarm, Home Screen web push repeated until "I'm coming", haptic taps) are proven
      on the founder's iPhone with a lab page on staging before Tasks 15 and 16 are
      re-planned. A voice call ("Call me") and an earlier App Clip stay open options.
36. **Out-of-the-box alerts** (2026-11-11): the founder's Samsung accepted the vibration
    call (`accepted=true`) and still did not vibrate, and Safari has no web vibration at
    all, so no web page can be relied on to buzz a phone. The founder chose:
    - **Android: web push now (Task 15).** One "Allow" tap at Connect; notifications
      vibrate through the phone's notification settings, on by default; they repeat
      every 5 s until "I'm coming", at most 60 (`notifications.seq`, migration 0006; every
      30 s at first, see decision 47).
    - **iPhone: the App Clip, brought forward** from Phase 3: the only zero-effort way to
      vibrate and alert a locked iPhone. Needs the domain, an Apple Developer account and
      a Mac; it starts once the founder has them.
    - **No voice calls** for now.
37. **Redis on Fly.io** (2026-11-11): Upstash's free plan (500,000 commands a month) ran
    out after a day and a half of staging: BullMQ polls Redis all the time (waiting for jobs,
    the READY safety sweep every 10 s, stalled-job checks), and per-command billing punishes
    exactly that. The worker stopped and READY could not commit. The founder chose our own
    Redis 7.4 on Fly.io instead (`ordorago-staging-redis`, Frankfurt, 1 GB volume, append-only,
    `noeviction`, private network only, password from a Fly secret), about $2–3 a month flat.
    It replaces Upstash in the hosting shortlist. Setup: `docs/staging.md` §2.
38. **Verified push subscriptions** (2026-11-16): the follow-up to the Task 15 security
    review. A new subscription starts unverified; the worker sends it a silent "Alerts are
    on for order #021" push (rule 2: only the worker sends). Accepted by the push service:
    verified (`subscriptions.verified_at`, migration 0007). Refused for good (400, 404,
    410): deleted, so made-up subscriptions disappear within seconds. 401/403 point at our
    own VAPID keys and delete nothing. READY still reaches unverified phones: verification
    protects the slots, not delivery, so a READY in the first seconds is never missed.
    After two security reviews (a sub-agent and the automated commit checks), when an
    order's 10 slots are full the order of who makes room is: unverified for over a minute
    (failed or made up), oldest first; then unverified within their first minute, newest
    first; then verified, oldest first. One push endpoint may follow at most 2 open orders
    (`subscriptions.endpoint_hash`, a keyed one-way hash, migration 0008), so real
    subscriptions made once can't be reused against every order. The confirmation has its
    own push topic and tray tag, and READY clears it.
39. **Spam on the staff queue** (2026-11-17, was open question 1): the founder chose a cap
    per location. At most 20 new customer-opened numbers a minute per location. Over that,
    an address (IPv6 counted per /64) that already opened 2 there that minute is refused
    with "Lots of orders right now"; past 3 times the cap (60 a minute), every new number
    waits. Joining an order that is already open is never limited, nor is the staff keypad.
    Tradeoff, raised by the automated security checks: someone with many addresses could
    hold a location at the ceiling for a while; customers then wait a moment or tell the
    counter, where staff type the number. Without a ceiling the same person floods the queue.
40. **Staff PINs** (2026-11-17, Task 17b): a display name and a 4-digit PIN per person per
    location (`staff_pins`, migration 0010), no account or email. Stored as a keyed hash
    (HMAC under a key derived from the server secret), not a salted hash: 4 digits can be
    tried offline in moments, so a copy of the database alone must be useless, and "unique
    per location" is then a database index. Rotating `BETTER_AUTH_SECRET` voids all PINs.
    A shared tablet cancels only with a PIN; the history names the tablet and the person
    (`order_events.actor_staff_pin_id`), never in the event payload. 5 wrong PINs within 5
    minutes lock that tablet's PIN entry for 5 minutes; each try is counted before it is
    checked. Owners and the location's manager add and remove PINs at `/owner/pins/<id>`
    (frame S7); the full team settings stay in Task 18.
41. **iPhone on the web: pager mode only** (2026-12-03): on staging, after the iPhone was
    locked and unlocked, the page stayed silent until reloaded. Two fixes (Tasks 19d and
    19e) did not bring the sound back on the founder's iPhone. The founder concluded that
    a locked iPhone, and sound after a lock, need the App Clip (decision 36). Until then the
    web fallback is pager mode with the screen on, which rings and repeats until "I'm
    coming", also with the silent switch on. No more web tricks for the locked case unless
    the founder reopens it. The 19d/19e code stays: it is harmless and covered by tests.
42. **Domain and Apple account** (2026-12-13): the domain is `ordorago.com`, registered at
    GoDaddy (the registrar holds only the domain and its DNS, no customer data). Staging
    uses `staging.ordorago.com` (Vercel), `api.staging.ordorago.com` (Fly.io) and sends email
    from `mail.ordorago.com` (Resend, EU), as in decision 33. The Apple Developer account
    is enrolled as an individual (Team ID `ZDUL8RVQSJ`), so the App Store shows the
    founder's name as seller; Apple can move it to a company later. Registered App IDs:
    `com.ordorago.app` (the small iPhone app an App Clip must ship inside) and
    `com.ordorago.app.Clip`, both with Associated Domains and Push Notifications. No App
    Store Connect record yet: it waits for the company question. Still needed for the
    App Clip: a Mac.
43. **Building the App Clip without a Mac** (2026-12-13): the founder chose:
    - **GitHub Actions macOS runners** build and test the iOS project on every push, in
      place of a Mac. The repository is private, so each Mac minute counts as 10 of the
      2,000 free minutes a month (about 20–40 builds); more costs about $0.06–0.08 a
      minute.
    - **XcodeGen** generates the Xcode project from a short text file on the runner. It is
      a build tool only; nothing of it ships in the app.
    - **App Store Connect as an individual now**, so TestFlight can put the App Clip on
      the founder's iPhone; Apple can move the account to a company later.
    - **Server side first (Task 20a):** the App Clip link file on ordorago.com, App Clip
      APNs tokens on the subscriptions endpoint, and an APNs sender in the worker (Node's
      own `http2` and `crypto`, no new dependency). Then the iOS project (20b), TestFlight
      (20c) and the Live Activity (20d).
44. **The order card's pushes are recorded like alerts** (2026-12-13, Task 20b PR 3,
    approved by the founder): `notification_kind` gains `update` (the card shows a new
    state) and `end` (the card ends). Each push is a `notifications` row with the same
    claims, retries and idempotency key as the alerts (rules 2 and 3); `seq` is the outbox
    event that changed the order. Additive migration only (two enum values). The card's
    APNs token is its own `liveactivity` subscription, sealed and hashed apart from the
    App Clip's, deleted 24 hours after the order closes like the others. The customer
    view also gains `since` (when the order was placed), so the card's waiting time is
    counted on the phone from real data (rule 10).
45. **App Clip alerts cannot be Time Sensitive** (2026-12-14, after the first iPhone
    test: the READY alert arrived without sound or vibration): Apple offers the Time
    Sensitive Notifications capability for full apps but not for App Clips (the App
    Clip's identifier does not list it, and signing refuses the entitlement), so Focus
    modes can silence App Clip alerts. Silent mode mutes the sound of every app (only
    Critical Alerts override it, for medical, safety and security apps). Breaking
    through Focus needs the installed app, later.
46. **A customer app before the App Store** (2026-12-14, after the App Store research in
    `reports/`): Apple requires the full app to do everything its App Clip does (guideline
    2.5.16) and it replaces the App Clip once installed, so `com.ordorago.app` becomes the
    customer app (scan or type a counter code, recent orders, the same order screens); the
    staff app comes later as its own app. Its tokens are stored with `app: "full"` inside
    the sealed address (no new column), so the worker sends to its topic, and its READY,
    reminder and correction alerts are Time Sensitive: they ring through Focus modes.
    Cancelled stays a normal alert. The App Clip's alerts are unchanged (decision 45).
47. **READY rings until "I'm coming"** (2026-12-14, after the founder's iPhone test: the open
    app rang once, the locked phone not at all, although READY and two reminders reached
    Apple): iOS plays one sound per notification and cannot loop it, and buzzes only when
    an alert arrives, never during its sound. So both apps ship a 5-second ring
    (`Customer/Sounds/ready.caf`) that READY and every reminder play, and reminders come
    every 5 s (they came every 30 s, then 10 s; the founder still felt a buzz then 8 s of
    nothing and asked for one every 2 s, which push alerts cannot do: Apple would throttle
    them, and AlarmKit cannot be started by a push): the locked phone rings and buzzes every
    5 s until "I'm coming" or the
    reminders end (5 minutes). With the app open, READY plays the pager sound on repeat and
    buzzes every 2.5 s until then (mute stops the sound, never the buzz), and
    the notification stays quiet. An App Clip's 8-hour permission rang silently on the
    founder's locked iPhone (second test, same day: no sound, no vibration, while Apple
    accepted every alert), so both apps ask iOS's own question once when the customer joins
    an order, and keep "Turn on alerts" on screen while the App Clip has only the 8 hours.
    A no leaves pager mode on offer; alerts are never required. The ring is a restaurant
    pager going off (rattling on a table, with beeps): two ElevenLabs drafts the founder chose,
    taking turns (`apps/ios/scripts/sounds`, built by `pnpm --filter @ordorago/ios sound`).
    It stands in until the commissioned chime. Silent mode still mutes the ring (only Critical
    Alerts override it); vibration remains.
    Both apps open on the same home when started with no link (scan the QR in the app, type
    the code under it, or reopen an order of the last 24 hours), never an empty screen: the
    one App Clip rejection reviewers report is a clip that shows nothing (Task 21b).

48. **Sign in with a 6-digit code, not a link** (2026-12-14, founder's request): the email
    carries a code (first in the subject, so it shows in the phone's notification) that is
    typed or pasted on the page that asked for it, on the same device. Better Auth's email
    OTP plugin, already in the package. It replaces decisions 24 and 27: no link means no
    scanner prefetch problem and no confirmation page. Details in Blueprint §10.

49. **Restaurants are checked before they take orders** (2026-12-15, founder's request and
    approved schema): a new restaurant gives its address, a website or Google Maps link
    (https), a business phone and, if it has one, a VAT or company number. It starts
    "pending": it can set up locations and print its QR stand, but cannot set up tablets, and
    its QR has no customer page, until ORDORAGO approves it ("usually within one working
    day"). Approval for now is a CLI run by ORDORAGO staff with database access
    (`pnpm --filter @ordorago/api review list|approve|reject`), which emails the owners;
    `REVIEW_NOTIFY_EMAIL` tells ORDORAGO about each new request. Restaurants that existed
    before were marked approved by the migration. Rejecting later also stops orders from
    tablets already set up. Screens: `docs/design/owner-setup-guide.html` frames 1, 2 and 7.

50. **A setup guide on /owner, from real data** (2026-12-15, founder's request): until a
    location says "We're live", `/owner` shows six steps: business details, location,
    print the QR stand, set up the staff tablet, test order with your own phone, go live.
    Each is done from data only: the stand by the owner's "I've printed it"
    (`branches.stand_printed_at`), the tablet by a working (not revoked) device, the test
    order by any order at the location that reached READY, going live by "We're live"
    (`branches.live_at`, approved restaurants only). Tablet, test order and going live stay
    locked, with the reason in words, until ORDORAGO has approved the restaurant (decision
    49). While the test step is open the page asks again every 10 s and when it comes back
    to the front. No invented progress (rule 10). `GET /v1/branches/{id}/setup`, owners and
    the location's managers only. Screens: `docs/design/owner-setup-guide.html` frames 3–6.
51. **An App Store review counter that goes READY on its own** (2026-12-21, after the App
    Store research in `reports/`: a reviewer stuck on "preparing" is the second rejection
    risk, and nobody stands behind the counter during review). The worker's
    `REVIEW_BRANCH_IDS` names one or more branches (empty everywhere else); every 5 s it
    taps READY, as the system, on their orders that have waited a minute, then commits it
    after the usual 3-second window. Both steps go through the state machine with their
    events and outbox rows (rules 2 and 12), so the alert, the reminders and the order card
    are exactly a real counter's. Real customers never see it: it acts only on the named
    branches, which belong to ORDORAGO's own review restaurant (rule 10 is about invented
    progress shown to diners; these are real state changes at a demo counter). No database
    change: the list lives in the worker's settings. Review notes and the QR: `docs/app-review.md`.
52. **The live setup** (2026-12-22, founder's go-ahead for a paid live server): separate from
    staging in every part. The web app is `app.ordorago.com` and the API
    `api.app.ordorago.com` (decision 33); `ordorago.com` keeps the website and the QR links,
    and moves anything that needs the API to the app's address. Releases are started by hand
    after staging has been checked. The iPhone app 1.0 talks to the live API only. Steps:
    `docs/production.md`.
53. **Light and dark mode everywhere** (2026-12-22, founder): the customer page, the owner
    pages, the staff tablet and the counter screen follow the device's own setting, with no
    switch; the website keeps its switch. READY looks the same in both. The web comes first,
    the iPhone app next. Colours and reasons: `docs/design.md`, "Light and dark mode".
54. **Lime on the website's offers** (2026-12-22, founder's request): the public website's
    offers and prices use lime as their accent (the founding offer, the yearly saving, the
    recommended plan, whose whole card is lime with Ink words), to make them more attractive. This narrows
    decision 6 for that section only. In the product, and on the rest of the site, lime still
    means READY. It is a fill under Ink words, or words on the Ink card, never words on Pearl.
    The free-days pill in the home page's closing card is one of these offers.
55. **A film on the first screen** (2026-12-22, founder's request): the website opens with an
    18-second silent film made for restaurant owners: a hook (stop shouting numbers, stop
    handing out pagers), the offer, three steps (they scan and their order opens, you tap
    READY, their phone rings), then the name with the free days. The headline says the same.
    There is one film
    per live language (lt, fr, en), following the
    page's language. The people and the room are AI pictures (Gemini, no real person or
    restaurant); every screen in it is the product's own. Source and render script:
    `apps/web/film/`. It loops, has a pause button, and stays still with reduced motion.
    Voice and music are not made yet; if they come, sound starts off, behind a visible button.
56. **The scan opens the order directly** (2026-12-22, founder): the website and the film show
    this as the main way, with typing the number as the other one. Both stay: the restaurant
    can put a tablet facing the customer that shows the new order's QR code at once, and
    scanning it opens the waiting page; restaurants without that screen keep the counter QR
    and the typed number. The founder publishes the website first and the tablet's QR screen
    is the next feature. **Built 2026-12-22**; the App Clip still
    asks for the number until its next App Store version reads the code. How the
    tablet learns of a new order (2026-12-22, founder): the owner chooses in the location's
    settings, "Staff type the number" or "ORDORAGO gives the number". The first is the
    default because it always matches the receipt. Plan:
    `docs/plans/2026-12-22-order-qr-screen.md`; screens: `docs/design/order-qr-screen.html`.
57. **One address per language on the website** (2026-12-22, founder's request): `/lt`, `/fr`,
    `/en` and the same for help and the legal pages, so search engines can index each
    language. This narrows decision 26 to the product: the customer, staff and owner pages
    still have no language in their address. An address without a language sends the visitor
    on: their own choice first, then the phone's language, then the country (Vercel's
    `x-vercel-ip-country`, read and never stored), then English. Only the live address may be
    indexed, never staging. After the release: add `ordorago.com` to Google Search Console
    and submit `/sitemap.xml`.
58. **The problem in pictures** (2026-12-23, founder's request): a sheet after "One order" and
    before the staff tablet draws five things that go wrong at a counter today (shouting,
    charging and cleaning pagers, losing them, food going cold, customers stuck nearby), each
    next to the same scene with ORDORAGO. It must be understood without reading, so the
    captions are a few words. Both pictures are always visible: a first version covered one
    with the other on scroll, and a fast visitor missed half of it. No figures: we have no
    neutral source for them. The scenes are drawn in code (`Problems.tsx`), so no picture
    licence is needed; lime is only the READY phone. The comparison table stays near the end.
59. **The test servers are off by default** (2026-12-23, founder's choice, to save money): the
    staging API, worker and Redis on Fly.io cost about as much as the live ones. They are
    switched on for a test of a server change and off again after. Merges no longer deploy
    them. The staging website on Vercel still follows `main`, but its pages that need the API
    only work while the test servers are on. Steps: `docs/staging.md`.
60. **The film is the hero** (2026-12-24, founder's request): on a phone the film runs edge to
    edge and melts into the page above the button; the offer, title and lede stay in the page
    for screen readers and search engines, because the film says them in pictures. On a computer
    it is as tall as the first screen allows. The files are 1080x1350 at a higher quality (about
    3.2 MB each instead of 1.8 MB).
    Since the same day the browser picks the lightest of three equally sharp copies (AV1 about
    1 MB, HEVC 1.6 MB, H.264 3.2 MB), and only after the first picture is there. `film/render.sh`
    makes them all.
    On a phone the film's size comes from the width only: Chrome on an iPhone, opened with the
    keyboard up, reports a screen of about 430 points, and the film shrank with it.
61. **Prices and the launch offer** (2026-12-24, approved by the founder; on the
    website since 2026-12-25; paying is not connected): **Free** up to 300 orders a month. **Pro** up to 100 orders a day: €39 a month,
    €29 a month paid for 1 year, €19 a month paid for 2 years. **Personalised**, unlimited orders
    with the restaurant's own logo, preparation animation, colours and message: €99, €79 or €59;
    the design costs €290 once on monthly and is free on 1 or 2 years. **Multi-branch** is Pro in
    each branch with 10% off, 20% from 5 branches. Two years come with 3 months more. A plan bought
    for 1 or 2 years renews yearly at the 1-year price, and we email before. Everybody starts with
    30 free days without a card, then moves to Free unless they choose a plan; money back for 30
    days after paying; a QR stand by post. The offer ends after the first 100 restaurants, really.
    We never ask for order numbers. The page shows the full amount paid and the later price, and
    no countdown. Orders never stop during service when a limit is passed: we ask to upgrade.
    READY stays lime in every personalised look. Prices exclude VAT. Screen:
    `docs/design/pricing-offer.html`. It replaced the 0 / 19 / 39 prices. The
    personalised look says "Soon" on the website. Still needed before selling: Stripe and its data-model change, order limits, the personalised look, and a
    load test for restaurants with 800 or more orders a day.
62. **The restaurant area looks like the owner's own shop** (2026-12-24, approved by the founder;
    built: login, what they cook, the name on the sign and the home; the rest of the setup and
    the plan page are not yet): the owner taps what they cook, and the whole area takes that look, with their
    name on a drawn shop. Kinds: burgers, kebab, pizza, chicken, sushi, noodles, tacos, bakery,
    donuts, coffee, ice cream, and "Something else", where they type their own dish and pick a
    colour. We store the kind, the typed dish and the colour per restaurant (data-model change
    approved with the screens). Pro is lime on the plan page, which extends decision 54 to that
    page only. The dishes move one at a time. Every screen is checked in all 13 launch languages,
    Arabic from right to left; only lt, fr and en go live until a native speaker has checked the
    others (rule 5). The founder wants every screen exactly as drawn. So the login photo stays dark
    on a light device, and buttons in this area take the shop's own colour. Differences kept on
    purpose: fields have a thin edge (contrast, rule 6), dishes stop moving after a few seconds,
    and the details we check (decision 49) have their own step. Setting up without our manual check (decision 49) is a separate decision,
    still open. Screens: `docs/design/restaurant-area.html`.
63. **One printed code opens the customer's own order** (2026-12-24, approved by the founder;
    built 2026-12-25; changes decision 56): no second screen for customers and nothing to type. Staff add
    each order, on any phone, tablet or computer. One order at a time waits for its scan, and the
    printed code opens that one. Staff see "34 not scanned yet"; they add the next order after the
    scan, or with one tap on "Skip 34, add 35". The customer confirms with one tap, "Yes, 34 is
    mine. Alert me", which also allows the sound. "Not my number" puts the order back to waiting.
    After a skip, or with two tills, the customer picks from the newest unconfirmed orders (3 at
    most, added in the last 3 minutes), and typing the number always works. Scanning too early
    shows "Almost there" and the order opens by itself. The waiting page has "Share with a
    friend": a code on the phone or a link, with a ticket and never the order's private token. The
    owner picks a setup by how busy the counter is: one printed code (up to about 40 orders an
    hour), two codes, at the till and where people wait (40 to 100), or numbered paper tickets,
    each with its own code (above 100). These limits come from a simulation with guessed scan
    times; check them in the first restaurants. The iPhone app and App Clip do the
    same since 2026-12-26 (not in the App Store yet). Tickets are printed 12 to an A4 sheet from "QR stand". A scan holds
    only a random id until the customer confirms; the order's token comes with the yes. The rule is
    one module, `packages/shared/src/scan.ts`. Screens: `docs/design/counter-code.html`.
64. **Counter, staff, team, order count and trials** (2026-12-24, approved by the founder;
    the counter and staff screens are built, the rest is not yet). An order waiting for more than 2 hours
    leaves the counter screen, not the staff's list: made-up numbers can't hold places there. **Red only means cancelled or an error**: the counter screen is dark, with lime
    tiles for ready and amber for being prepared, in every restaurant's look. The newest ready
    number is the biggest and up to 19 stay visible. **Staff screen**: the whole tile is the READY
    button, undo (rule 12) shows in the same place, and tiles close up only after a quiet moment,
    so no number moves under a finger. The four oldest orders turn amber after 10 minutes. Typing a
    number finds or adds it. **Team** (built 2026-12-24): the system makes each 4-digit PIN and
    shows it once, before Save; a new PIN stops the old one at once; removing can be undone for
    10 minutes. Owners and managers are listed without a PIN, as they sign in by email. **Order
    count**: an order counts for the plan once, when the customer scans and confirms it; more
    phones on the same order and test orders do not count. The team also sees restaurants with many
    orders and few scans. **Free trial** (built 2026-12-25): one per restaurant, recognised by company
    number or address, when it signs up and again when we approve it (data-model change approved with
    the screens). A returning restaurant can open its old account, use Free or choose a plan; a new
    owner tells us, and gets new free days only when we checked it (`review approve <id>
    <sent> --new-owner`). Restaurants that signed up
    before the plans (`pilot`), approved or not, keep everything without a limit.
    What a plan allows is one module, `packages/shared/src/plan.ts`. Screens:
    `docs/design/counter-and-team.html`. Build order for decisions 61 to 64:
    `docs/plans/2026-12-24-restaurant-area.md`.
65. **Admin page, free server, failures and Stripe** (2026-12-24, approved by the founder;
    the admin page is built, 2026-12-25; Stripe is not). We keep checking every restaurant (decision 49), once all its details are filled
    in, from our own **admin page**: approve, ask for a fix, refuse or pause, each with an undo,
    and a health page. A paused restaurant takes no new orders; open ones can be finished. The
    page shows only what is measured, and never says a company was "found": it links to the
    register or a search. Who may open it: `ADMIN_EMAILS`. The 30 free days start on approval. **Hosting for the start**: one Oracle
    Cloud Always Free server in Frankfurt for the API, worker, web app, Redis and Postgres, instead
    of Fly.io, Neon and Vercel; a paid server once the first restaurants pay. The founder opens the
    account, and the move of the live service needs their yes on the day. **Stripe** in test mode
    first, with a `subscriptions` table and the ids of handled events (data-model change approved);
    a failed payment never stops orders during service. The plans page is built (2026-12-25), with
    paying switched off until the founder has a Stripe account. Screens: `docs/design/admin.html`. Plan:
    `docs/plans/2026-12-24-hosting-admin-stripe.md`.
66. **Supabase instead of Fly.io** (2026-12-24, chosen by the founder; replaces the Oracle server
    of decision 65, whose files wait in pull request 121 as plan B): the database, the API and the
    jobs move to one Supabase project in Frankfurt (`eu-central-1`); the web app stays on Vercel.
    Redis and BullMQ go. Three helper tables were approved: `jobs`, `rate_limits` and
    `short_lived`. The move of the live service needs the founder's yes on the day. Plan and test
    results: `docs/plans/2026-12-24-supabase.md`.
67. **The last old screens follow the new look** (2026-12-25, asked for by the founder, who said to
    build without a drawing first): location settings, the QR stand's page and the tablet's own
    setup stand in front of the restaurant's shop (decision 62); "not set up", the invitation and
    "page not found" use the photo of the sign-in page. Settings are cards that say what they are
    set to and open one at a time; Save shows once something changed. The setup guide
    shows the next step as one big card, a restaurant we could not check still sees its shop, and
    the order QR screen at the till wears the restaurant's colours. These replace frames O1 to O4,
    O6, S5, Q1 to Q5 and 3 to 7 of the setup guide. The printed paper itself did not change.
68. **Setting up, easier** (2026-12-25, founder: "the design is perfect, but it's a bit hard to use as
    a restaurant manager or owner"). Same look, clearer steps; `docs/design/restaurant-area.html`
    shows them.
    - *Order numbers* asks what an owner can answer at the till: "Do your receipts have an order
      number?", with yes, yes with a letter, and "no, or I'm not sure" (we number the orders). The
      same number stands on a receipt, the customer's phone and the staff screen, and changes as
      they type. The field starts empty: a wrong guess left in place would refuse real customers.
    - *How busy* speaks of people waiting, not orders per hour, with one suggested start.
    - *Staff screen*: what it is for, two numbered steps, and the page sees the screen arrive by
      itself, so "Tablet connected" is no longer a button. "Use this device" asks whose device
      it is, with nothing chosen: on their own the owner stays signed in and comes back to
      setting up; on the shared one they are signed out. Every step can wait ("I'll do this later").
    - *Test order*: only the current step is coloured, one sentence says what to do, and an owner
      with a single phone has their own way.
    - One word for one thing: QR code, staff screen, team, screens.
    - Why: recognition over recall and visible system status (Nielsen's heuristics 1, 2, 5 and 6),
      one decision at a time (Hick's law), a worked example beside the choice (Sweller's
      worked-example effect), a default people can change (Johnson and Goldstein, 2003).

### Skills

13. **Security and planning skills** (2026-11-02): install `security-guidance`. Partial
    superpowers is fine.
14. **UI skills** (2026-11-02): `frontend-design` for all product UI. `design-taste-frontend`
    (taste-skill) only for the marketing site, so the app keeps one consistent style.
69. **Prints a restaurant is proud of** (2026-12-25, asked for by the founder; replaces the single A6
    stand of Task 18b). The owner picks one of four designs (their colour, their shop front, dark,
    white) and a size (A6, A5, A4, A3 or a 10 × 10 cm sticker), then prints at home or takes the
    file: a PDF for a print shop with 3 mm past the cut and the cut marked in the file, a plain PDF,
    or a PNG picture. An office printer holds A4, so small sizes come several to a sheet with
    lines to cut along. One drawing (`stand/poster.ts`) makes the preview and every file; the QR
    code is drawn as shapes in pure black, and nothing covers it or its white border. No lime on
    paper. The PDF is written by our own small module: no new dependency. Made on the device, so it
    works with any server version.
70. **A restaurant can sell several foods** (2026-12-25, asked for by the founder: "there is a restaurant
    that sells burgers and pizza at the same time"). Owners tap up to six and press Next. The first
    one gives the colour and stands biggest in the shop's window; the others stand beside it, and a tap
    changes which one is first. Counter screen, till screen and prints use the first one's colour and
    dish. Stored in a new column, `organizations.more_foods` (empty for everybody of before, so
    nothing changes for them and the old server keeps working). **Adding a food later is one entry
    in one file**: `docs/foods.md`; a test says what is missing. With more than 12 foods the page shows
    the common ones first, then "See all" and a search.
71. **Choose a plan first, then the card** (2026-12-25, asked for by the founder: "restaurant owner
    should choose the plan from the start, and after that he should add his credit card also… they
    pay 0 until the free trial ends"). Right after the business details, the owner sees the plans and
    adds a card on **Stripe's own page**: we never see the number, only its brand and last four
    digits. Nothing is charged that day. When ORDORAGO approves the restaurant, the 30 free days start
    and a subscription is made at Stripe whose first payment is on their last day. Not approved, or
    cancelled before that day: nothing is ever charged. "Decide later" stays, so the website's "no
    card needed" stays true, and the restaurant is on Free after its 30 days. Two years are paid once
    and cover 27 months, then a year at a time. The personalised design (290 €, monthly only) is part
    of the first payment. A failed payment keeps the plan while Stripe tries again; then Free, never
    closed. Multi-branch asks for no card: we contact them. **Off until** `STRIPE_SECRET_KEY` and
    `STRIPE_WEBHOOK_SECRET` are set on the new server; a live key also needs `STRIPE_LIVE=true`.
    Our decision is written down before Stripe is
    asked, and every run ends what is not wanted there, so an answer lost on the way can't charge
    anybody (security review by a separate agent, 2026-12-25).
    New tables `billing` and `stripe_events`. No Stripe package was added. Before the first real
    payment: one full run with Stripe's test keys, and VAT settled with an accountant.
72. **A photo of the code is worth nothing at home** (2026-12-25, asked for by the founder: "if
    someone take picture of the QR code and goes to his home… and keep entering to other orders"). Two
    switches in the location's settings, "Real customers only". **Only orders you added** (on for
    every new restaurant, off for the ones of before): a typed number nobody added at the counter
    never reaches the staff screen; the phone says "34 isn't added yet" and opens it by itself once
    it is. **Only inside my restaurant** (off until the owner turns it on, standing at the counter
    with a phone): the customer's phone shares its place once, after a screen that says why; we
    compare it (150 m, plus how unsure the phone is, at most 150 m more), and never keep or log it. It
    is off by default because some customers refuse to share their place, and then need the counter.
    The scan then counts as "was inside" for 30 minutes, never longer. A code on the till's screen, a
    shared link and numbered tickets work as before. Trying numbers one after the other is stopped
    after 40 misses in 10 minutes from one address. A person who fakes their phone's position can
    still get in; the till's screen, with a new code for every order, is the strongest choice.
    Settings `guard` and `place` (no new table). Security review by a separate agent, 2026-12-25.
    The iPhone app and App Clip follow both rules since 2026-12-26: iOS asks for the place only
    after our own screen says why, and the place is sent once and never kept. Reviewed by a
    separate agent.
73. **Personalised has the restaurant's own logo** (2026-12-25, asked for by the founder: "if he gonna
    select customized… he can add his logo also"). The owner picks any picture, sees it at once on a
    drawing of a customer's phone, sizes it with one slider and saves. It shows on the customer's page,
    the counter screen and the screen with the code. The picture is drawn on a 256-pixel square on the
    owner's own device; the server keeps only the plain picture, never a file as it was sent, in a new
    table (`logos`), so no new storage service. Nobody can open it
    before we approve the restaurant. It shows while the plan is Personalised, or while
    Personalised is chosen during setup and the free days; it goes away and comes back with the plan
    by itself. Colours, animation and message of Personalised are still made by us with the
    restaurant (the 290 € design). Only works with the new server and Stripe on.
74. **One provider for the server and the database: Supabase** (2026-12-26, asked for by the founder:
    "remove fly at all… we just use the server of Supabase"). Replaces Fly.io, Redis and Neon
    (decisions 37 and 52) and finishes decision 66. The API and the worker are the same code as
    before, as two Edge Functions (`apps/functions`). Live updates travel through Postgres itself;
    a function may live 150 seconds on the free plan, so a stream ends after 100 and the screen is
    back at once without a word. The database calls the worker only when something is due. Every
    table is closed to Supabase's own public web address, which is also off. The API keeps its
    address, `api.app.ordorago.com`, through a small Vercel project that holds a secret: nobody
    reaches the functions around it, and visitors can't fake their address. No test servers any more.
    Measured on the real project before the move: 2,800 requests a minute from 24 phones at once,
    none lost, half of them under 0.15 seconds. Known limits of the free plan: 500,000 calls a month,
    which is a handful of busy restaurants; no backups made by Supabase; asleep after a week without
    use. The paid plan (from $25 a month) lifts all three: to decide before the fifth restaurant.
75. **Several orders on one phone, and a real end** (2026-12-26, asked for by the founder: "what if they
    got a lot of orders… what will happen [on the] end screen and… after they do a review" and "we
    won't save the orders for long on their screens"). On the web page now, on the iPhone after
    Apple's check. "Add another order" keeps the first one: each is followed, and whichever is ready
    takes the screen and rings; one "I'm coming" answers every order that is ready at that counter.
    The round button at the top opens the list, ready ones first and big. After pickup the page asks
    one thing (a Google review, or the private stars, never both), "Not now" is as easy, then says
    thank you with the restaurant's own pages. A finished order leaves the list at once and the phone
    after two minutes, the time staff have to take a "Collected" back; there is no history. The phone
    keeps only the open orders' tokens, a day at most.
    Drawing: `docs/design/app-first-screen.html`.
76. **The way back is at the top** (2026-12-26, asked for by the founder: "putting the back button at the
    end is weird and not best practice"). Every owner page has the same round arrow in the top
    corner, there while the page scrolls. The box someone types in is lifted above the phone's
    keyboard on every page (`apps/web/src/customer/keyboard.ts`).
    The same goes for what else stood at the end of a page ("the sign out button also, all the
    buttons in the bottom"): signing out is in a round account button in the other top corner,
    "I'll do this later" is there too while setting up, and what can be done with a plan is a list.
    The end of a page holds its one main button and nothing that leads away from it.
77. **Signing up from anywhere in Europe** (2026-12-26, asked for by the founder). The country comes first,
    already set to where the connection is (Vercel's header, read and never stored), from a list of
    53 that is searched by any name a country has. Russia and Belarus are left out (EU sanctions).
    A phone number has its own country code, any in the world. Spaces, dashes, brackets, `00`, and
    the 0 dialled at home are taken out for the owner; a pasted number brings its own country; what
    can't be a number is explained when they leave the box. Stored as `+37061234567`. The rules are a
    table from Google's libphonenumber (`apps/web/src/lib/phone-rules.ts`), no new dependency.
    A language menu with more than 8 languages is alphabetical and searchable; the customer page
    turns its row into a menu above 4.
    Address suggestions while typing come from Photon (OpenStreetMap, komoot GmbH, Germany; free, no
    account, no promise that it is always up), only from the chosen country. On while
    `ADDRESS_SEARCH_URL=https://photon.komoot.io/api/` is set on Vercel; the privacy page then says
    so by itself. Any address can always be typed by hand.
78. **"I'll do this later" goes on to the next step** (2026-12-26, founder: "it keeps stuck in that
    step"). Putting off the tablet opens the test order, which works without one; putting off the
    test order leaves "Go live" as the next step. The setup guide passes over what was put off and
    keeps its button, so it is one tap away; it still counts as not done. A cookie on the owner's
    device remembers it for one location (`later-<location>`), nothing on the server.
79. **The QR code is made when we approve the restaurant** (2026-12-26, founder's request; changes
    decisions 49 and 50). Before that there is no code to print, open or share, and the setup guide
    says why. The first button is **Download** (a PDF), not Print: few owners have a printer at
    hand. A print shop's file, a picture and printing now are under "Other ways". Taking the code in
    any of these ways ticks the step; it can also wait, like the steps of decision 78. The way on
    also carries the steps put off in its address (`?later=`), so a tap before the page has woken
    up counts too.
80. **The free days come before any price** (2026-12-26, founder: owners "feel like they gonna pay
    now"). On the plans page and on the website every plan starts at "€0 for 30 days", with the
    later price, the saving and "+3 months free" under it. The founder first said 14 days, then
    chose to keep 30. Said also while cards are not open yet. Still no countdown, no "most
    popular", and the full amount and the later price are always shown (rule 10).
81. **One look for every email** (2026-12-26, `apps/api/src/letter.ts`): Ink header with the logo as
    text, one Ink button, and a plain text version with the same words. No pictures, no tracking.
    Our own "restaurant to check" email has one button, View, which opens that restaurant on
    `/admin` to approve or refuse, after signing in if needed.
82. **We can give money back and delete a restaurant** (2026-12-26, `/admin`). Both ask first,
    because they can't be undone. A refund gives back what is left of one payment, and can end the
    plan at once. Deleting needs the restaurant's name typed, is refused while customers wait, and
    ends the plan at Stripe first: if Stripe does not answer, nothing is deleted. It erases names,
    address, links, logo, look, QR codes, staff names, invitations and the accounts of people with
    no other restaurant. The order history stays (append-only, rule 2) but no longer says whose it
    was. It gives no money back by itself, and the same restaurant may later sign up as new.
83. **Every owner sees their plan** (2026-12-26, founder: "I didn't find anything to change the
    plan"). One line with the plan they have and "See plans". It comes first, right under the
    picture, while there is something to decide or put right (no plan and card chosen, a payment
    that failed); once settled it goes under the tiles, so daily work comes first. Restaurants from before the plans (`pilot`) see it too, as "No limits";
    nothing changes for them unless they choose a plan. The plans page opens for the restaurant it
    was opened from (`?restaurant=`), also when Stripe sends the owner back. The free days left are
    said there too, and no longer over the picture of the shop.
84. **A busy day is told in totals** (2026-12-26, founder: "if they have 900 orders"). Up to three
    open orders, the owner's home shows their numbers. With more, it shows how many wait and how
    many are ready; the numbers themselves are the staff tablet's job. The page never grows.
85. **The staff screen for a new worker in a rush** (2026-12-27, founder: "think like a very
    stupid counter worker"; `docs/design/staff-rush.html`). Changes decision 64: words instead of
    pictures, two lists, one line that says what to do or what just happened, and three buttons
    ("+ New order", "Other number", "Cancel an order"). A bar shows the real 3 seconds left to
    undo. The first time on a device, and from "How it works", four practice taps teach it;
    nothing is sent. The language is a select, ready for many. New orders added without internet
    are shown as "Saved" too. On the counter screen every ready number has the same size, as big
    as fits: the newest comes first but is no longer bigger, because the customer looks for their
    own number, not for the newest.
86. **A scan opens the order without a question** (2026-12-27, founder: "in normal case ... it
    shows directly"; second part of `docs/design/scan-and-big-numbers.html`). Changes decision
    63. One order waits for its scan: it opens at once. Several: the customer taps their number,
    and that is the only tap. The question ("Is this your order?") is left for the cases where it
    may be somebody else's: staff skipped it, another phone has it open, this phone said "Not my
    number" before, or a second phone scanned in the last 2 minutes and still has no order.
    "Not my number" stays under the number: the order then waits for its scan again under a new
    token, so the wrong phone can't follow it, unless somebody else typed its number meanwhile.
    An order that is ready can't be given back. Same limit per address as before. Only the web page
    asks for this (`direct` in the scan request); the iPhone app and the App Clip get the same
    answers as before, until a later version of the app.
87. **"Problem?" on the staff screen** (2026-12-28, founder: "after 1 minute they figure out that
    this order is not ready yet" and "sometimes he will never come back"). Changes decision 85:
    the third button is "Problem?" instead of "Cancel an order". It asks what happened, in plain
    words, then which number, and that is all: "The food isn't ready yet" (the recall of decision
    28, until now only behind "Other number"), "The customer never came", or "Cancel an order"
    (same steps and PIN as before). Why: under stress people know the problem, not our words for
    it (recognition over recall), and a wrong READY must be as easy to take back at 2 minutes as
    at 2 seconds. The customer's page and alert now say sorry. A customer who never came: staff
    close the READY order (`not-collected`). It ends as EXPIRED, like auto-close, with the staff
    member on the event, and never as COLLECTED, so collection times stay true. It needs the internet: sent
    late, it could close an order that is ready again. No undo: if the
    customer does come later, staff simply give the food. A ready number shows its minutes from
    the fifth on, so a forgotten one stands out. The iPhone app says "Almost!" until its next
    version.
88. **Signing up from the sofa** (2026-12-28, founder: "it's a bit hard for them to create the
    account", "they can't see the dashboard without acceptance from the admin", "I don't want
    [a] competitor who [signs] up and [tries] to use it"; `docs/design/owner-easy-start.html`).
    Changes decisions 50, 63, 77, 78 and 80. Signing up is an email code and two short pages: name
    and country, then address, a link and a phone, which is what we need to check them. Nothing to
    set up, no plan to choose; "30 days free. No card." is said on the first page. The first
    location is made with it, from what fits most restaurants of the country. Why: a person who
    signs up from an advert has no receipt, tablet or printer at hand, and every question that can
    wait is a reason to stop (progressive disclosure).
    Until ORDORAGO accepts the restaurant there is no dashboard, on the pages and in the API: the
    owner sees what happens next, a silent film of one order from start to finish (nothing to
    try), and can correct what they sent. Correcting sends no email; the check uses the latest, and
    an approval of older details is refused, in the admin panel and on the command line.
    Once accepted, everything is open, with "Before your first customer" on top: download the QR
    code, connect the staff screen, try one order, in any order. Each line goes when it is really
    done, and with the third the list goes for good: the server sets `live_at` itself, so there is
    no "We're live" button and no "I'll do this later". The two questions left moved to where they
    matter: "Do receipts have a number?" comes before the first staff screen, "How busy is your
    counter?" is next to the QR code. The look is chosen from the picture of the shop.
    Reading and choosing a plan stays possible in the API while waiting; the pages do not lead there.
89. **Languages, countries and being found** (2026-12-28, founder: "the SEO and GEO and the
    possibility of adding new languages easily", "extend [...] in countries of Europe, and [...] in
    [a] specific country"; `docs/languages.md`, `docs/growth.md`). Changes decision 11's switch: a
    language is one line in one list (planned, draft, live), `pnpm lang` takes it from an empty file
    to a translator's sheet to live, and CI refuses a live language with a missing text. Drafts show
    English where they are not translated, and only where `LANGUAGE_FLAGS` names them. The other
    planned languages of the blueprint are in the list too, 30 in all; still three live.
    The website grows two ways from one list: a page per country, and a page per city inside it.
    Lithuania and France are open. No city yet: a city page needs something true about that city, as
    copies with another name are doorway pages. The address has the same words in every language.
    A new page, "Buzzers or phones?", answers what owners search for before they know us, and says when buzzers are the
    better choice. Search engines and AI assistants get schema.org data and `llms.txt`, both made
    from the page's own texts and the real prices, with no rating or review.
90. **An alarm, and a true help page** (2026-12-29, founder: "continue work", after the list of what
    is left before launch). The alarm is a scheduled GitHub workflow: no new service, no cost, no
    key. Help now says how a restaurant really starts (sign up, we check, the dashboard opens), what
    it costs after the free days, and how to cancel or get money back. The privacy policy names what
    was missing: the restaurant's address, phone, website and company number, and what we see of
    its card. The terms are unchanged: a lawyer reads the new ones first.
91. **The customer scans first** (2026-12-30, founder: "the client [...] scan the qr code first and
    show the number showed to him to the counter", "They won't click anything"; approved mockup
    `docs/design/scan-first.html`). A fourth way of working for a location, `counter: "first"`,
    chosen by the owner; the three others stay as they are. The scan shows a number, and no order
    exists yet. The number appears under "New" on the staff screen; one tap accepts it and the
    order starts (undo for 15 seconds). So staff match a number they can read on the phone, and
    nobody chooses an order from a list.
    A scan nobody accepts goes 10 minutes after its page was last open, 30 at most. Where the till
    prints its own numbers, phones wait as K1, K2... and staff type the receipt's number while
    accepting. A customer without a phone gets the next number, said aloud.
    Browsers allow sound only after a touch, so the page asks for one (a bell to touch since decision
    93; a touch anywhere counts). A phone that was not touched is marked "Call out loud" for staff.
    Waiting scans have their own table, `arrivals` (a number, a random key, times; deleted after
    24 hours). One address can hold about a quarter of the places at the same time; a keyed hash of
    it is kept only while the phone waits. A tenth of the numbers stays free for staff, who can
    always add a customer: with none left, the phone that waited longest scans again.
    The iPhone app and its practice came with decision 93.
92. **The customer's page is the restaurant's own shop** (2026-12-30, founder: "use new design direction
    for the customer"; mockup `docs/design/customer-shop.html`, drawn again after their corrections).
    Every screen shows the drawn shop of decision 62: the restaurant's name on the sign (its name, not
    the location's), its colour, and its dish, which moves while the order is made. It fills the phone
    from edge to edge, and the browser's own bars take the shop's colour. Under it one white (or Ink)
    panel says one thing. READY stays the whole screen in lime, with a tick and no
    picture of the food (the founder, the same day). The three
    waiting scenes of the page go; the iPhone app keeps them until its own update. The number has no
    sign in front of it: 43 at the counter is 43 on every screen.
    After pickup everyone is asked for stars, and the restaurant's social pages are there at once.
    Whoever gave stars then sees "Review on Google Maps", if the restaurant has a link. The founder
    first asked for it after 4 or 5 stars only. Google forbids asking only happy customers for a
    review ("review gating") and may remove a restaurant's reviews for it, so the button does not
    depend on how many stars it was. Without stars there is no Google button. This replaces "never
    both" in decision 75.
93. **Scan first is the way** (2026-12-30, founder: "You should update everything to this new way",
    "each one who scan, he will got a number"). Every new restaurant works like decision 91, and
    nobody is asked how busy the counter is or, before the first tablet, about receipts. A till that
    prints its own numbers is a choice in the settings. The test order, the staff practice, the
    printed sign ("Scan to get your number"), the counter screen, the website, the help and the
    privacy page say the same. A location from before keeps its way and sees one choice: scan first,
    or what it uses now. Nobody can newly choose the older ways.
    The iPhone app and App Clip 1.1 cannot be changed while Apple reviews them, so the server speaks
    their language: they get a key shaped like a scan's and their number on the screen that asks
    "Is 43 yours?". Whatever is tapped there, only the counter can accept it, and the order then
    opens by itself. The server can't know whether that phone may make a sound, so staff are always
    told to call its number out loud as well. Its words are for the older way until the app's next update.
    **The touch.** Android lets a page ring only after a touch, and people who are not asked do not
    touch. So a large bell sits right under the number, and again on the next screen if it was not
    used: it says what they win and what they could lose, swings for under five seconds, and answers
    at once with two beeps, a buzz and a tick. The number never waits for it. One tap on the second
    screen also asks for alerts on a locked phone.
94. **Scan first for every restaurant, and the owner can change it** (2027-01-01, founder: "switch it
    for all accounts and make it by default", "they can change it"). The two live restaurants from
    before were switched that day; only Apple's review counter keeps its way while the app is under
    review. The settings always show the choice: they scan first, or the counter takes the order
    first and the customer scans after. This replaces "nobody can newly choose the older ways" in
    decision 93. Two codes and tickets stay only where a location already used them.
95. **The phone that scanned is remembered, and a new order needs a yes** (2027-01-01, founder: "even
    if he refreshes, he keeps in this page, and there he will find the button to order again").
    After the stars, or "Not now", the page stays on its last screen: a refresh, a second scan of the
    printed code or a second tab all come back to it, until the phone forgets the order after 24
    hours. "Order again" is there, and on a cancelled or expired order too. It asks "Start a new
    order?" first; only the yes asks for another number. "Add another" while an order is prepared
    asks the same. This replaces the rule that a scan, or 15 minutes, after the end was a new visit.
    Another browser or a private window can't be recognised: that would need tracking, and everybody
    on the restaurant's wifi looks the same to the server. Such a scan gets a number, but it is no
    order until the counter accepts it, and it disappears by itself after 10 minutes.
    Sharing with a friend was a small link. While the order is prepared it is now a button.
