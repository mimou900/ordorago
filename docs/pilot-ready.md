# Pilot-ready run

The "pilot-ready" gate (`docs/blueprint.md` §14): the full flow works on every device in
the test matrix (§15). Two halves:

- **Automated, on every change:** the end-to-end suite against the real stack
  (`pnpm --filter @ordorago/web test:e2e:stack`, CI job "End to end (real stack)"), and
  the customer page in Chromium, WebKit and Firefox (`test:e2e`).
- **By hand, on real phones, on staging:** this page. Emulators don't show a locked
  iPhone dropping its connection.

Fill in one row per device as you go: ✅ works, ⚠️ works with a note, ❌ fails (with what
you saw). Date and initial each run.

## Before you start

- Staging is up: `https://ordorago-staging.vercel.app/r/<counter code>` opens the
  customer page. The test location "Test counter" has the code `gbd7byn4`.
- The staff side (tablet, counter screen, owner settings) needs staff sign-in on staging,
  which needs `staging.ordorago.com` (decisions 33 and 42; its DNS records are not live
  yet). Until then, press READY from a computer on the
  local stack, or ask Claude to press it on staging.
- Sound on, not on silent, battery saver off for the first pass; then repeat the READY
  steps with battery saver on.

## Steps for each phone

1. **Connect:** scan the counter QR (or open the link), type a number, "Track my order".
   You see "Being prepared".
2. **Alerts:** accept notifications if asked (Android), or turn on pager mode (iPhone).
3. **Lock the phone** and wait one minute.
4. **READY** is pressed on the tablet. Within a few seconds: Android shows a notification
   on the lock screen with sound and vibration, repeated every 30 s; an iPhone stays
   silent while locked (Safari freezes the page; only the App Clip can ring a locked
   iPhone, decision 36) and shows READY when unlocked. Then, on iPhone: tap the page
   once ("Tap anywhere to turn sound back on" shows until you do), recall and READY again
   with the screen on: it rings like a pager, also with the silent switch on.
5. **I'm coming:** the ringing stops; the tablet shows "On the way".
6. **Collected:** the page says "Collected." and the screen may sleep.
7. **Recall:** on a new number, READY, then "Not ready yet": the phone says "Almost!" and
   rings again at the next READY.
8. **Cancel:** on a new number, cancel with a reason: the phone shows the reason.
9. **Reload and lock:** reload the page mid-wait, lock and unlock: it comes back to the
   same order and state.

## Device matrix

| Device | Browser or mode | Steps 1–9 | Notes | Date / by |
| --- | --- | --- | --- | --- |
| iPhone, recent iOS (26.x) | Safari, pager mode | 1–7, 9 ✅ after fixes; 8 not run | ⚠️ Silent after a lock until reload: Tasks 19d and 19e did not fix it. With the screen on it rings and repeats, also on the silent switch. Locked iPhone and sound after a lock: App Clip (decision 41) | 2026-12-03 / founder + Claude |
| iPhone, recent iOS | Chrome | | | |
| iPhone, older iOS (16.4–17) | Safari | | | |
| Android (Samsung) | Samsung Internet | | | |
| Android | Chrome | 1–7, 9 ✅; 8 not run | Locked: notification, sound, vibration about 3 s after READY. Repeats every 30 s arrive silently (likely Android's notification cooldown) | 2026-12-02 / founder + Claude |
| Android | Firefox | | | |
| Android | Brave | | | |
| Huawei without Google services | Default browser, pager mode | | | |
| Any phone | Instagram in-app browser | | | |
| Any phone | Facebook in-app browser | | | |
| Tablet (staff queue) | Chrome or Safari, landscape | Keypad 34 → READY in under 3 s, no instructions | | |
| TV or spare tablet (counter screen) | Chrome | Numbers appear after READY, leave after Collected | | |

The App Clip row (§15) waits for Phase 3.

## Results

Write what failed and what was changed here, newest first, so the next run knows.

- **2026-12-03, iPhone re-test after Task 19e:** still no sound after a lock, and the
  "Tap anywhere to turn sound back on" line did not show. The cause is not known. The
  founder stopped the web work here (decision 41): iPhone customers use pager mode with
  the screen on until the App Clip. The staff side waits for `staging.ordorago.com`
  (decision 42).

- **2026-12-02, first run (staging, customer side; staff side pressed by Claude):**
  - Every phone stayed on "Connecting": staging Redis had run out of memory (the
    repeating jobs kept every finished run). Fixed in Task 19b (#48); `docs/staging.md`
    says what to check.
  - Android: after Collected there was no way to start a new order the same day. Fixed
    in Task 19c (#49): "Track another order". Replaced on 2026-12-26: scanning again starts a
    new order, and a page opened 15 minutes after the end does too, so the button is gone.
  - iPhone: after the phone was locked, the page made no sound until reloaded (iOS
    leaves the sound stopped). Task 19d replaced sound that iOS reports as stopped: not
    enough, the re-test stayed silent because iOS still said "running". Task 19e: on
    iPhone and iPad, sound is rebuilt at the first tap after the page was hidden, and
    the page says "Tap anywhere to turn sound back on" until then.
  - Not run yet: step 8 (cancel needs a staff PIN on staging), the other Android browsers,
    iPhone Chrome, older iOS, Huawei, in-app browsers, tablet and counter screen.
