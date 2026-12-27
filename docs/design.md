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

## Customer screens (390 × 844, Ink)

Shared: padding `32px 24px 28px`, restaurant logo (44 px circle) and name (Outfit 18/700)
at the top, content spread with `space-between`. From Preparing onwards, a mute button
(44 px, icon plus accessible label) sits in the top bar on the inline-end side.

**Primary button** (every screen except READY): Pearl fill, Ink text, full width, 58 px
pill, pinned to the bottom within thumb reach. Lime is reserved for READY (CLAUDE.md
rule 8).

1. **Connect:** "Track your order" (Outfit 38/700); "Enter the number on your receipt.
   No app, no account."; "Order number" field (76 px tall, Outfit 38/700, centred,
   numeric keyboard, placeholder "e.g. 034"); Pearl full-width "Track my order" button
   (58 px, pill) — *changed from lime in the frame*; language pills EN / FR / LT (44 px);
   "Powered by" logo. A number outside the branch's format shows an inline error under the
   field (Coral text plus icon, not colour alone).
2. **Preparing** — *updated from the frame to match `docs/ux.md`*:
   - Top bar: restaurant logo and name, mute button.
   - Number block, centred: "Your order", `#034` (Outfit 96/700), "Change number" link.
   - Waiting scene between the number and the status (decided 2026-12-14,
     `docs/design/waiting-animation.html`): a pan tossing the logo's O's, the amber O
     bouncing, or a simmering pot, about 200 × 160 (smaller on short screens). The scene
     comes from the branch and number, so every phone following the order and the iPhone
     app show the same one, and it never changes mid-wait. Hidden from screen readers;
     still with reduced motion.
   - Status: "Being prepared" (Outfit 26/700, amber).
   - Queue position from real data: "2 orders before yours", rolling down as orders
     ahead are collected; at 1 it becomes "You're next". If the branch has enough history,
     a "Usually ready in about N min" line from real data, otherwise nothing.
   - Three-step list (received · preparing "Now" · ready for collection).
   - Typo safety: after much longer than the branch's typical wait, a quiet line "Still
     waiting? Check the number on your receipt."
   - Alert card, one option chosen by what the phone can do (Blueprint §4):
     - push available: "Go sit down. We'll buzz you the moment it's ready." → **Turn on alerts**
     - no push: "Keep this page open and we'll ring when it's ready." → **Keep my phone
       as pager** (no SMS option: decision 34)
     - alerts already on: "Alerts are on. Go sit down." and no button
   - The card's button is the screen's primary button: Pearl, full width, pinned to the
     bottom. "This page updates live." sits just above it.
3. **READY:** whole screen lime, Ink text; check in a 112 px Ink circle; "Your order is
   ready!" (Outfit 40/700, `aria-live="assertive"`); `#034` (Outfit 112/700); pin icon and
   "Collect it at the counter"; Ink "I'm coming" button (64 px, lime text) that turns into
   the card "You're on your way! / The restaurant knows you're coming."
4. **Collected** (decision 75, `docs/design/app-first-screen.html`): food photo, "#034 collected",
   "Enjoy your meal!", then one question: a Google review or private stars, with "Not now". After it:
   "Thank you!", the restaurant's own pages, and the way back to other open orders.

## Still to design

- Cancelled, Reconnecting, Expired and Recalled customer states, queue position and the
  alert choice: mockups in `docs/design/customer-states.html` (approved 2026-11-04).
- Staff screen: mockup in `docs/design/staff-rush.html`; the counter screen's numbers: the first
  part of `docs/design/scan-and-big-numbers.html` (both approved 2026-12-27, decision 85). The
  rest of the counter screen: `docs/design/counter-and-team.html` (approved 2026-12-24,
  decision 64). The cancel dialog and tablet setup are still those of
  `docs/design/staff-and-counter.html` (approved 2026-11-04).
- Owner settings: mockup with Task 18, before it is built (decided 2026-11-02).
- The design board frames for Connect and Preparing still show the old versions; the
  specs above are the source of truth.
