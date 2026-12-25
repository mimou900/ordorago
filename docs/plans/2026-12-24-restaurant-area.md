# Restaurant area: build order

Decisions 61 to 64 in `docs/open-questions.md`. Each step is one branch and one pull request, with
its own tests. Strings go through next-intl; only lt, fr and en are live (rule 5).

| Step | What the owner gets | Needs first |
| --- | --- | --- |
| 1 | Counter screen: lime ready tiles, amber being prepared, readable with 60 orders | |
| 2 | Staff screen for rush hour: tile is the button, undo in place, type to find | 1 |
| 3 | One printed code: "not scanned yet", skip, confirm, pick, share with a friend | 2, security review |
| 4 | Team: the system makes the PIN, new PIN, remove, who cancelled | security review |
| 5 | Setup around their own shop: what they cook, colour, name, how busy, order numbers | data model (decision 62) |
| 6 | Tablet pairing, a test order, the new home | 3, 5, security review |
| 7 | Free trial, order count, plan limits, returning restaurants | data model (decision 64), security review |
| 8 | Paying: plans, invoices, changing or ending a plan | Stripe account and data model, founder's yes, security review |
| 9 | Personalised look; iPhone App Clip opens the order directly | 3, 8 |

Done: 1 and 2. From 5 and 6: what they cook, the name on the shop's sign and the new home (free days
left join it with step 7). 5 and 6 are done.

New restaurants are still checked by us before they take orders (decisions 49 and 65).

## Every designed screen (2026-12-24)

| Design | Screen | State |
| --- | --- | --- |
| restaurant-area | Start (login), email code | matches; "See plans" opens the website's prices |
| restaurant-area | What do you cook, something else, name on the sign | matches |
| restaurant-area | Connect the tablet, code on the tablet | matches (a scanned code still needs one press on Next, so a link can never join a tablet to someone else's restaurant) |
| restaurant-area | Test order | matches, with a real order; one line says which number to type, and "Try it here" for an owner with only one device |
| restaurant-area | How busy, order numbers | matches; one field takes a number from a receipt, so B-120 or 1234 work too |
| restaurant-area | Owner home | matches |
| restaurant-area | Plans, after the free days | matches; paying is not connected (it waits for the Stripe account), so instead of "Choose this plan" the page says nothing can be paid yet |
| counter-and-team | Counter screen | matches, with the restaurant's dish and name; a second language and the sound button are added |
| counter-and-team | Staff screen | built; it follows light mode, the drawing is dark |
| counter-and-team | Team and PINs | matches; owners and managers have no PIN buttons, as they sign in with their email |
| counter-and-team | Order count, returning restaurant | matches, in the shop's own frame; on Free the count is for the month |
| counter-code | One printed code and its customer screens | matches; numbers are shown as on the receipt (034), a friend's scan opens the order directly, and staff see an amber strip and phone signs instead of a list row |
| admin | To check, restaurants, health | matches; payments, backups and email lines are left out until they are measured, and each check says what looks right instead of "found" |

Before any API release: confirm with the founder that hosting is paid and running
(`docs/production.md`). Before selling to restaurants with 800 or more orders a day: a load test.

## Rules that must hold in every step

- An older customer page, App Clip or tablet keeps working while a new version rolls out.
- The scan rule lives in one module with unit tests for every situation in
  `docs/design/counter-code.html`, including two tills and two phones scanning at the same moment.
- Passing a plan limit never stops an order during service.
