# App Store listing (draft for version 1.0)

Every field App Store Connect asks for, ready to paste. English is the source and French
is below. The App Store has no Lithuanian: phones in Lithuania see the English page. The App Review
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

> No more pagers. Scan the QR code at the counter, go and sit down, and your phone rings when
> your order is ready.

**Description:**

> ORDORAGO replaces the restaurant pager with your own phone.
>
> Scan the ORDORAGO QR code at the counter and your order opens. Some places ask for the
> number on your receipt. Then go and sit down. When the kitchen presses READY, your phone rings and vibrates, even when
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

## French page

| Field | Value |
| --- | --- |
| Subtitle (30) | Votre téléphone est le bipeur |
| Keywords (100) | bipeur,commande prête,retrait,à emporter,restaurant,café,comptoir,file d'attente,snack,collecte |

**Promotional text (170):**

> Fini les bipeurs. Scannez le QR code au comptoir, allez vous asseoir, et votre téléphone
> sonne quand votre commande est prête.

**Description:**

> ORDORAGO remplace le bipeur du restaurant par votre propre téléphone.
>
> Scannez le QR code ORDORAGO au comptoir et votre commande s'ouvre. Certains restaurants
> demandent le numéro de votre ticket. Ensuite, allez vous asseoir. Dès que la cuisine
> annonce que c'est prêt, votre téléphone sonne et vibre, même verrouillé, jusqu'à ce que
> vous touchiez « J'arrive ».
>
> • Pas de compte, pas de nom, pas de numéro de téléphone.
> • Suivez votre commande sur l'écran verrouillé pendant l'attente.
> • Sonne comme un bipeur et vibre toutes les quelques secondes jusqu'à votre réponse.
> • Vos commandes récentes restent 24 heures sur votre téléphone.
> • En français, en anglais et en lituanien.
>
> Pas besoin d'installer l'app : scanner le code ouvre un petit extrait d'app. Installez
> ORDORAGO pour garder vos commandes récentes et pour que la sonnerie passe à travers les
> modes de concentration.
>
> Pour les restaurants : ORDORAGO est un abonnement pour professionnels, vendu sur
> ordorago.com. Il n'y a rien à acheter dans l'app.

App Clip subtitle: Voyez quand votre commande est prête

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

Six pictures of 1206 × 2622 (Apple's first size) and 1320 × 2868 (6.9-inch) in English and French, made by
`node docs/design/app-store/render.mjs` from `docs/design/app-store/page.html`. The first
three show in search results, so they tell the whole story: scan, go sit down, it rings.
Every phone shows a real screen (photographed by `.github/workflows/ios.yml`). No prices, no
other platforms, no web addresses: Apple refuses those.

The same command makes the wide pictures for the product page header (3840 × 1646) and
search (3840 × 2560). Sizes and safe areas:
[Apple's creative asset specifications](https://developer.apple.com/app-store/creative-assets-specifications).

## Availability

Every country and region, not only Lithuania and France: the App Clip opens only where the
app is on sale, so a visitor from another country would otherwise get an error.
