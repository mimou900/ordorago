# Hosting, failures, admin and Stripe

Approved by the founder on 2026-12-24 (decision 65). It adds to
`2026-12-24-restaurant-area.md`.

## 1. Restaurants are still checked by us (decision 49 stays)

A restaurant appears in the admin only when every detail is filled in: what they cook, name,
address, company number, phone, website or map link. Until we approve it, it can finish its setup
and print its code, but not take orders. We approve, ask for a fix (the owner sees exactly what to
change and sends it again) or refuse. Every decision can be undone for 8 seconds, then the email goes.

- The server compares company number and address with earlier accounts (decision 64).
- EU VAT numbers can be checked in VIES, the EU's own free service. Lithuanian and French company
  registers open as links first. An automatic check that fails never blocks; it says "not checked".
- The free 30 days start on approval, so nobody loses days while waiting.

Screens: `docs/design/admin.html`. Only named ORDORAGO accounts get in, after the email code and a
second factor. Every action is written to a log with who and when. Security review before merging.

## 2. Hosting for the start

Our server must be awake all the time: phones and tablets keep a live connection, and the worker
sends the alerts. It must be in the EU, with Redis and Postgres near it.

| Option | Cost a month | Verdict (official pages, 2026-12-24) |
| --- | --- | --- |
| Fly.io, as now | about $10 | Works. Two 512 MB machines, one 256 MB, one small volume |
| Oracle Cloud Always Free, Frankfurt | 0 | 2 processors and 12 GB: room for API, worker, Redis and Postgres. Needs a card. May run out of free machines, and may take back a machine that is idle for 7 days (processor, network and memory all under 20%) |
| Northflank Sandbox, Frankfurt | 0 | Always on, 2 services and 1 database. Its terms allow only commercial use they approve: ask first |
| Render or Koyeb free | 0 | Sleep when quiet: an alert would arrive late. Not suitable |

Postgres on Neon's free plan gives 100 compute hours a month, about 400 hours at the smallest size.
Our worker reads it every half second, so it never sleeps and stops after about 17 days. Vercel's
free Hobby plan is for non-commercial use only, so it does not fit once restaurants pay.

**Proposal:** one Oracle server in Frankfurt with everything in Docker Compose (API, worker, web,
Redis, Postgres, Caddy for HTTPS). Built in `infra/server/` without the web app, which stays on
Vercel for now; measured, it uses about 300 MB, so no size keeps it above the idle limit
(`docs/server.md`). The images are the ones CI already builds, so the same setup runs on any other server.
Move to a paid server when the first restaurants pay.

Moving without losing orders: build and test the new server next to the old one; restore a copy of
the database; measure 24 hours of test orders; then, at night with restaurants closed, stop the old
API, copy the last data, switch the addresses, and keep the old servers for a week. Keep the same
push keys: without them every saved phone alert is lost. Production needs the founder's yes on the day.

## 3. When something goes wrong

| What breaks | What people see | State |
| --- | --- | --- |
| Restaurant's internet, order already on the list | Taps are saved on the tablet and sent when it is back; the banner says so | built |
| Restaurant's internet, new order | Staff can still add numbers; the banner says phones are not ringing, call the number | to build |
| Counter screen loses internet | It keeps the last numbers and shows it is not live | "Reconnecting" is built; add the time |
| Customer's phone loses internet | The number stays; the page checks again by itself; a push arrives later | built |
| Tablet breaks or battery dies | Pair any phone in under a minute; the list is on the server | to test |
| API or worker crashes | Restarts by itself; READY is in the database, so the alert is sent after the restart | restart to set up |
| Whole server is lost | New server from the same files and the last backup; target one hour | to build |
| Database damaged | Encrypted backup every night in another place, restored as a test every week | to build |
| A bad update | The previous version comes back with one command; migrations stay backward compatible | to build |
| Email service down | Signed-in tablets keep working; codes are retried | to test |
| Stripe down | Orders never depend on Stripe; payment events are sent again later | to build |

A check outside our server asks every 5 minutes if orders, alerts and backups work, and emails the
founder. A free GitHub Actions schedule can do it without a new service, but it can start late.

## 4. Stripe

The founder creates the account, fills in the company and bank details, and enters the keys. Test
mode until the founder says go live.

- Stripe's own payment page and customer portal: no card number ever touches our servers.
- The six prices of decision 61, Stripe Tax for EU VAT, VAT numbers, invoices in the owner's language.
- New data (needs the founder's yes): one `subscriptions` row per restaurant (Stripe ids, plan,
  period, status, end date) and the ids of handled payment events, so an event never counts twice.
- A failed payment: email, retry, a clear message on the owner home. After 14 days the plan becomes
  Free. Orders never stop in the middle of a service.
- Personalised setup (290 euros on monthly plans), refunds within 30 days, renewal emails.

## Order of work

1. Backups, health check and restart rules (they help on any host).
2. New server next to the old one, tested, then the move.
3. Admin: check, approve, ask for a fix, pause. Then the list and health.
4. Steps 1 to 7 of `2026-12-24-restaurant-area.md`.
5. Stripe in test mode, then live on the founder's word.
