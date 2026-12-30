# Design reference

Source: `docs/design/ordorago-logo-board.html` (exported design board, 9 frames; open it
in a browser). This file records what the frames specify so code can match them without
unpacking the board. Where a frame conflicts with `docs/ux.md` or the rules in
`CLAUDE.md`, the docs win; the specs below already include the decisions recorded in
`docs/open-questions.md`.

## Tokens used in the frames

| Token | Value | Use |
| --- | --- | --- |
| Ink | `#14161F` | Main background (customer screens are dark) |
| Pearl | `#F6F4EE` | Text on Ink, light background |
| Signal Lime | `#C8F031` | READY only: READY screen, "I'm coming", counter-screen numbers, last O of the logo. Website only: accent of the offers and prices (decision 54) |
| Amber | `#F2B64D` | Preparing |
| Coral | `#FF5A4E` | Errors (not used in any frame) |
| Surface | `#1E2130` | Cards and input fields on Ink |
| Border | `#3A3E50` | Decorative lines only (1.70:1 on Ink, below the 3:1 controls need) |
| Control border | `#737889` | Edges of inputs, selects, outline buttons, choice cards: 4.10:1 on Ink, 3.63:1 on Surface (WCAG 1.4.11; added 2026-11-03) |
| Muted line | `#4A4E60` | Empty rings, dashed placeholders, inactive borders |
| Divider | `#2A2D3A` | Rules on Ink |
| Text secondary | `#A3A6B4` | Secondary copy |
| Text tertiary | `#8C90A0` | Captions, "Powered by" |
| Text on lime card | `#C9CBD4` | Secondary copy on the Ink card inside READY |

### Light and dark mode

Approved 2026-12-22 (`docs/design/light-mode.html`). Every screen follows the device's own
setting, without a switch; only the public website has one. The table above is dark mode.
Light mode swaps Ink and Pearl, and `lightTheme` in `packages/shared/src/tokens.ts` holds the
rest (contrast is tested there):

| Token | Light | Why |
| --- | --- | --- |
| Surface | `#FFFFFF`, edge `#DDD9CF` | A white card needs an edge to stand out on Pearl |
| Text secondary / tertiary | `#5A5D6B` / `#6B6E7B` | 5.9:1 / 4.6:1 on Pearl |
| Control border | `#8A8679` | At least 3:1 |
| Amber text | `#8A5A00` | Amber is 1.7:1 on Pearl. Amber shapes keep `#F2B64D` with an Ink edge |
| Coral text | `#B3261E` | Coral is 2.8:1 on Pearl |
| Counter numbers, ready ticks | Ink on lime | Lime is 1.2:1 on Pearl |

The READY screen and the printed stand are the same in both modes.

The board offers two alternative limes (`#B6F23A`, `#9BE84A`); `#C8F031` is the default.

Fonts: Outfit 500/700 (wordmark, headings, numbers), Inter 400/600 (UI).

## Logo

The wordmark is "ORDORAGO" in Outfit 700 with each O drawn as a circle:

- O width and height `0.72em`, ring stroke `0.115em`, side margin `0.035em`.
- Letter spacing `-0.01em`, line height 1, aligned on the baseline.
- On Ink: O1 and O2 are Pearl rings; O3 is a solid lime dot with glow
  `box-shadow: 0 0 0.22em <lime>59`.
- On Pearl: Ink rings; O3 is lime fill with an Ink ring, no glow.
- "Powered by" version: 15 px, rings in `#A3A6B4`, O3 lime.
- Accessible as `role="img" aria-label="ORDORAGO"`, letters `aria-hidden`.

Build it as one `<Logo>` component in CSS, not an image.

### The logo is the tracker

| State | O1 | O2 | O3 | Label | Label colour |
| --- | --- | --- | --- | --- | --- |
| Received | Pearl fill | Pearl ring | Pearl ring | "Order received" | Pearl |
| Preparing | Pearl fill | Amber fill | Pearl ring | "Preparing" | Amber |
| Ready | Pearl fill | Pearl fill | Lime fill + glow `0 0 0.24em <lime>66` | "Ready — come and get it" | Lime |

The frame transitions background, border colour and shadow over 300 ms. Per the motion
rules, the build should animate only transform and opacity (for example by cross-fading
layered fills).

## Icons

- App icon / App Clip: Ink rounded square (radius ≈ 22.5% of size), lime dot ≈ 43% of
  size, soft lime glow.
- 120 px, 64 px and 32 px favicon: same shape, no glow.
- Notification (monochrome): ring with a centred dot, single colour.

## Counter QR stand (A5, French version)

Ink background, 56 px padding.

- Top: restaurant logo placeholder.
- Headline (Outfit 62/700): "Scannez. / Asseyez-vous. / **On vous prévient.**" (last line lime).
- QR (232 px white tile) beside the same line in Lithuanian and English:
  "Nuskenuokite. Atsisėskite. Pranešime." / "Scan. Sit. We'll buzz you."
  and "Sans application · Be programėlės · No app".
- Footer: ORDORAGO wordmark (30 px) and "Le bip, sans le bipeur."

The Blueprint also asks for a line saying the page is available in 30 languages; the
frame doesn't have it yet.

## Customer screens (393 wide, full screen)

Decision 92, mockup `docs/design/customer-shop.html`. Two parts on every screen but READY:

- **The shop** fills the top, under the phone's clock: the drawing of `apps/web/src/owner/shop-art.ts`
  (street, sign with the restaurant's name, awning, window with the dish) on the restaurant's colour.
  It takes the room the words leave, 150 px at least. White
  round buttons on it: language, mute, the way back to other orders, and the logo if there is one.
  The dish moves only while they wait for the kitchen, and is still with reduced motion.
- **The panel** (corners 32 px, padding 24 px) says one thing, centred. Title Outfit 32/700. The main
  button is Pearl on Ink (Ink on Pearl in light mode), 58 px, full width. Other ways are quiet links.

Every phone gets the same drawing (founder, 2026-12-30). Sizes are written for 393 x 660, and one
number, `--s`, scales them all by width and height (0.8 to 1.2). Nothing scrolls from 320 x 568 up, in
any live language: words that were longer than the English ones have shorter web texts
(`customerWeb`). Text stays 13 px or more (social names 12) and what people touch 44 px or more.

On its side, the shop stands beside the panel. The server draws the shop, so the phone gets one
restaurant's drawing and no more script.

1. **Scan first:** the number as big as the room allows, "Show this number at the counter", then the
   bell to touch: "Tap so your phone rings", "Or you could miss your order" (76 px). Any touch on the
   page counts and is answered with two short beeps, a buzz and a tick. The bell swings for under five
   seconds, then rests. Nothing waits for the tap: the counter can accept without it.
2. **Type a number:** "Track your order", the field (76 px, numeric keyboard, example in the branch's own
   format), "Track my order". A wrong number says so under the field: Coral, an icon and words.
3. **Preparing:** the number, "Being prepared" (amber), "2 orders before yours" from real data ("You're
   next" at 1), three steps as bars, then one alert card by what the phone can do:
   - push available: **Turn on alerts**
   - no push: **Keep my phone as pager** (no SMS option: decision 34)
   - alerts already on: no button
   - not touched yet: the bell of the first screen instead of the card; one tap wakes the sound and
     does the first two
   Quiet links in one row: "Share", "Add another", "Change number" or "Not my number". A phone that
   scanned first has no third one: its number is always its own.
4. **READY:** the whole screen lime, Ink text: a tick in a circle, "Your order is ready!"
   (`aria-live="assertive"`), the number, where to collect it, and the Ink "I'm coming" button (64 px,
   lime text), which turns into "You're on your way!".
5. **Collected:** "Enjoy your meal!", five stars for everyone, their social pages, "Not now". Then "Thank
   you!" and, for whoever gave stars, "Review on Google Maps" if the restaurant has a link.
6. **Several orders:** the ready ones first, lime and big, then one line for each other.
7. **Cancelled, expired, reconnecting, not ready yet:** the same two parts with their own words.

## Still to design

- Cancelled, Reconnecting, Expired and Recalled customer states, queue position and the
  alert choice: first drawn in `docs/design/customer-states.html` (approved 2026-11-04).
- Staff screen: mockup in `docs/design/staff-rush.html`; the counter screen's numbers: the first
  part of `docs/design/scan-and-big-numbers.html` (both approved 2026-12-27, decision 85). The
  rest of the counter screen: `docs/design/counter-and-team.html` (approved 2026-12-24,
  decision 64). The cancel dialog and tablet setup are still those of
  `docs/design/staff-and-counter.html` (approved 2026-11-04).
- Owner settings: mockup with Task 18, before it is built (decided 2026-11-02).
- The design board frames for Connect and Preparing still show the old versions; the
  specs above are the source of truth.
