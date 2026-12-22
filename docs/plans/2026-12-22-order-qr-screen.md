# Order QR screen (Task 36) Implementation Plan

> **For agentic workers:** use executing-plans to work through this plan task by task.
> Steps use checkboxes (`- [ ]`). **Waiting for the founder's approval; nothing is built.**

**Goal:** a tablet facing the customer shows the new order's own QR code. One scan opens the
waiting page with nothing to type. The counter QR with the typed number stays as it is.

**Spec:** decision 56 and `docs/design/order-qr-screen.html`.

## The owner's choice (location settings, "New order QR codes")

| Option | For | What staff do | Risk |
| --- | --- | --- | --- |
| **Staff type the number** (default) | restaurants with numbers on their receipts | type the receipt number, press "Show QR code" | a few taps per order |
| **ORDORAGO gives the number** | restaurants without numbered receipts | nothing if the customer scans; "Next number" if they don't | an unscanned number is offered to the next customer until staff press "Next number" |

The first is the default because it always matches the receipt and a mistake is fixed by
typing again. The setting does nothing until a tablet is set up as an "Order QR screen".

## How it works: one mechanism for both options

- The location has at most one **offer**: a number and a random ticket, kept in Redis.
- The QR is `https://ordorago.com/r/<counter code>?s=<ticket>`. The ticket never contains the
  order's private token, and it stops working after 15 minutes.
- **The order is created by the scan**, through the same `insertOrder` as a typed number. So
  a typo or a customer who doesn't scan leaves nothing in the queue, and no new order status,
  event or cancel path is needed. If the number is already open, the phone joins it (rule 11).
- The tablet hears about the offer and the scan over its own live stream, like the counter
  screen does.
- In automatic mode the next offer is made about 4 seconds after a scan. The number carries
  on from the last one offered today, stays inside the location's number format, skips open
  orders, and starts again from the first number each service day. If Redis loses it, it
  carries on from today's newest order.

## Data model (needs approval)

- `device_mode` gains `order_qr` (one migration, additive).
- `branches.settings` (jsonb) gains `orderQr: "staff" | "auto"`, default `"staff"`. No migration.

No new dependency and no new service.

## Rules that matter here

- Scanning gives no tap, and phones only allow sound and alerts after one. The waiting page
  therefore opens with its existing "Turn on alerts" card, which becomes the important step.
- Never an old code on the screen: it goes away when scanned, replaced, hidden, after 3
  minutes in staff mode, or as soon as the tablet is offline.
- No lime on this screen: nothing is ready yet (rule 8).
- One order QR screen per location in this version. Two tills with a customer tablet each
  need a till name on both tablets; later, if a pilot restaurant asks.
- iPhone: today's App Clip opens the link but ignores `?s=`, so it asks for the number, as
  now. It needs a small change and a new App Store version to open the order directly.

## Tasks

### Task 1: Shared and database
- [ ] `orderQr` in the settings schema, defaults and update schema, with tests
- [ ] `nextNumber(format, last, openNumbers)`: range, prefix, wrap, skip open, all open
- [ ] `device_mode` value through drizzle-kit

### Task 2: API
- [ ] Offer store in Redis (make, replace, take, clear; ticket and expiry), with tests
- [ ] `PUT` / `DELETE /v1/device/offer` for queue tablets: show, next, hide
- [ ] `GET /v1/device/offer/stream` for the order QR screen
- [ ] `connect` accepts `{ ticket }` or `{ number }`; same rate limits and flood cap; unknown
      or expired tickets answer `ticket_expired`
- [ ] Changing the option or revoking the tablet clears the offer

### Task 3: Order QR screen (`/staff/order-qr`)
- [ ] Setup choice, waiting, QR, connected, offline; light, dark, portrait; wake lock

### Task 4: Staff tablet
- [ ] "Show QR code" on the keypad, only when an order QR screen is set up
- [ ] The strip "On the customer's screen", with Hide or Next number

### Task 5: Customer page
- [ ] `?s=` connects by itself, then the ticket leaves the address bar
- [ ] Expired ticket: the usual number form with one line saying why
- [ ] The phone already follows another order: ask nothing, open the new one

### Task 6: Owner settings, texts (lt, fr, en), docs
### Task 7: iPhone app and App Clip read the ticket (new App Store version)
### Task 8: Checks
- [ ] Unit, API and database tests; end-to-end: staff type, tablet shows, phone scans, READY
- [ ] Accessibility check; `/security-review` by a fresh sub-agent (public endpoint, tickets)
- [ ] Staging, then a real phone scanning a real tablet
