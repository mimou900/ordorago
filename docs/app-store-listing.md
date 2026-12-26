# App Store listing (draft for version 1.0)

Every field App Store Connect asks for, ready to paste. English is the source. The
Lithuanian and French listings need a native speaker, like the app's texts. The App Review
notes are in `docs/app-review.md`.

## App information

| Field | Value |
| --- | --- |
| Name (30) | ORDORAGO |
| Subtitle (30) | Your phone is the pager |
| Category | Food & Drink (no secondary category) |
| Content rights | Contains no third-party content |
| Age rating | Answer "None" or "No" to every question: 4+ |
| Privacy Policy URL | https://ordorago.com/privacy |

## Version 1.0

| Field | Value |
| --- | --- |
| Support URL | https://ordorago.com/support |
| Marketing URL | https://ordorago.com |
| Copyright | 2026 (your name, or the company once it exists; the same as the DSA trader block) |
| Keywords (100) | pager,order ready,pickup,takeaway,restaurant,cafe,counter,queue,buzzer,food court,collect |

**Promotional text (170):**

> No more pagers. Scan the QR code at the counter, type your order number, and your phone
> rings when your order is ready.

**Description:**

> ORDORAGO replaces the restaurant pager with your own phone.
>
> At the counter, scan the ORDORAGO QR code and type the number on your receipt. Then go
> and sit down. When the kitchen presses READY, your phone rings and vibrates, even when
> it's locked, until you tap "I'm coming".
>
> • No account, no name, no phone number.
> • Follow your order on the Lock Screen while you wait.
> • Rings like a pager, and vibrates every few seconds until you answer.
> • Your recent orders stay on your phone for 24 hours.
> • In Lithuanian, French and English.
>
> You don't even need to install the app: scanning the code opens a small App Clip.
> Install ORDORAGO to keep your recent orders and to let READY ring through Focus modes.
>
> For restaurants: ORDORAGO is a subscription for businesses, sold on ordorago.com.
> There is nothing to buy in the app.

## App Privacy ("Data collection")

The answers given in App Store Connect on 2026-12-22, approved by the founder. They must
match `/privacy` and the `PrivacyInfo.xcprivacy` of the app and the App Clip; change all
three together (a test checks the two files).

- **Do you collect data?** Yes.
- **Other Data**: the order number, the order's status times and the optional star
  rating. Purposes: App Functionality and Analytics (showing restaurants how their service
  runs). Not linked to the user's identity. Not used for tracking.
- **Identifiers → Device ID**: the Apple push token. Purpose: App Functionality. **Linked**,
  because Apple counts everything privacy law calls personal data as linked, and `/privacy`
  treats the token as personal data. Not used for tracking. It is encrypted and deleted 24
  hours after the order closes.
- Nothing else: no name, email, phone number, contacts, third-party analytics or tracking.
- **Location is not "collected"** in Apple's sense: only a restaurant that takes orders inside
  (decision 72) needs it, after our own screen says why; the server compares it once to answer
  that request and never keeps or logs it.

## App Clip

| Field | Value |
| --- | --- |
| Default experience: subtitle (56) | See when your order is ready |
| Action | Open |
| Header image | 1800 × 1200 PNG or JPEG, RGB, no transparency, no text |
| Advanced experience | URL prefix `https://ordorago.com/r` (Apple refuses a trailing slash), same subtitle, action and image |

## Screenshots

At least one set for the 6.9-inch iPhone (1320 × 2868) or the 6.5-inch (1284 × 2778 or
1242 × 2688), showing the app in use: the home screen, an order waiting, READY, and the
order card on the Lock Screen.

## Availability

Every country and region, not only Lithuania and France: the App Clip opens only where the
app is on sale, so a visitor from another country would otherwise get an error.
