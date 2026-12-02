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
  which needs the domain (decision 33). Until then, press READY from a computer on the
  local stack, or ask Claude to press it on staging.
- Sound on, not on silent, battery saver off for the first pass; then repeat the READY
  steps with battery saver on.

## Steps for each phone

1. **Connect:** scan the counter QR (or open the link), type a number, "Track my order".
   You see "Being prepared".
2. **Alerts:** accept notifications if asked (Android), or turn on pager mode (iPhone).
3. **Lock the phone** and wait one minute.
4. **READY** is pressed on the tablet. Within a few seconds: the phone rings like a pager
   (sound, vibration where the phone allows), a notification shows on the lock screen
   (Android web push), and the READY screen is there when you unlock.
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
| iPhone, recent iOS (26.x) | Safari, pager mode | | | |
| iPhone, recent iOS | Chrome | | | |
| iPhone, older iOS (16.4–17) | Safari | | | |
| Android (Samsung) | Samsung Internet | | | |
| Android | Chrome | | | |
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

- _No run yet._
