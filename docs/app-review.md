# App Store review package

What ORDORAGO gives Apple's reviewer, and how to set it up. Background and sources:
`reports/App Clip App Store approval.md`. Decision 51 covers the review counter.

## The review counter

The reviewer has no restaurant and nobody stands behind the counter, so one counter
turns its orders READY on its own, one to two minutes after they're placed.

1. Make one restaurant called "ORDORAGO review" with one location called "Review counter".
   Approve the restaurant (`pnpm --filter @ordorago/api review approve <id> <sent time from the list>`). Set its
   order numbers ("Order numbers on your receipts") to 1–999.
2. Copy the location's ID (the last part of its page's address, `/owner/locations/<id>`)
   into the server's settings: `REVIEW_BRANCH_IDS=<id>`, sent as `docs/production.md`
   says under "Settings". The log of the `jobs` function then says "review counter on".
3. Print its QR stand from `/owner`. You'll need the QR image and the counter link
   (`https://ordorago.com/r/<code>`) for App Store Connect.
4. Test it yourself: scan, enter 42, lock the phone. READY should ring one to
   two minutes later.

Leave this restaurant out of any real use. Its orders go READY with nobody cooking.

## App Store Connect → App Review Information

**App Clip URLs:** the review counter's link (`https://ordorago.com/r/<code>`).

**Sign-in required:** No. Customers have no accounts.

**Notes** (paste and fill in the link):

> ORDORAGO replaces restaurant pagers. A customer scans the QR code at the counter, their
> order opens, and the phone rings when it is ready. There are no
> accounts and nothing to buy in the app. Restaurants subscribe on our website as
> businesses (guideline 3.1.3(c)).
>
> To test, we run a review counter where every order turns READY on its own about one
> minute after it is placed:
>
> 1. Scan the attached QR code with the Camera, or open <link>. The App Clip opens. In the
>    full app, tap "Scan" or type the code printed under the QR code.
> 2. In a restaurant the order now opens by itself. Nobody creates orders at the review
>    counter, so tap "Type my number", enter any number, for example 42, and follow it.
> 3. Allow notifications when iOS asks.
> 4. Lock the phone. About a minute later the order turns READY: the phone rings with a
>    pager sound and vibrates every 5 seconds.
> 5. Open the notification and tap "I'm coming". The ringing stops.
>
> The order card (Live Activity) shows the status on the Lock Screen the whole time.
> Customers who refuse notifications can keep the screen on instead ("pager mode").

**Attachments:** the QR image, plus a 30–60 second screen recording of steps 1–5 on an
iPhone.

**Contact:** a phone number that answers during review.

## Before submitting

- The app and the App Clip use the live server (`api.app.ordorago.com`, decision 52), which
  must stay up during review.
- App Store Connect: the default App Clip experience (an 1800×1200 image with no text, a
  subtitle, the action "Open"); an advanced experience for the prefix
  `https://ordorago.com/r/`; every storefront except mainland China
  (its extra documents, 2026-12-24); Food & Drink; the age rating; the App Privacy
  label (it must say the same as `/privacy`); DSA trader details; screenshots (iPhone
  only: the app must not declare iPad, or Apple asks for iPad ones).
- The App Clip experience works only after Apple releases the version. Leave several days
  between release and printing QR codes for restaurants.
