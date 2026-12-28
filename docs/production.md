# Production (live)

The servers real restaurants and the App Store app use (decisions 52 and 74). Everything runs in
Frankfurt.

| Part | Where | Address |
| --- | --- | --- |
| Website, counter QR links | Vercel project `ordorago`, region `fra1` | `https://ordorago.com` |
| Web app (customers, staff, owners) | the same Vercel project | `https://app.ordorago.com` |
| API | Supabase project `ordorago` (`qglnroubcuwjcvvwighj`), Edge Function `api` | `https://api.app.ordorago.com` |
| The API's front door | Vercel project `ordorago-api` (`infra/door`) | the same address |
| Worker (alerts, reminders, clean-up) | Edge Function `jobs`, called by the database | not for visitors |
| Postgres 17 | the same Supabase project | private |
| Email | Resend, `mail.ordorago.com` | sends as `login@mail.ordorago.com` |

QR codes and stands print `ordorago.com/r/<code>`. A browser that opens one moves to
`app.ordorago.com`, the only address the API accepts (`apps/web/src/lib/origins.ts`). On an
iPhone the App Clip opens from either address.

Every host under `app.ordorago.com` receives the sign-in cookie. Point nothing else there.

## How it fits together

- **The front door** passes every request on to the function, in Frankfurt, with a secret header
  (`PROXY_SECRET`). Without it the function answers 404, so nobody can go around the door, and the
  visitor's address (for the limits) is the one Vercel saw, never one the visitor wrote.
- **Queries** go through Supabase's transaction pooler, one at a time per connection: it loses
  queries that are sent before the last one was answered. **Live updates** are the exception:
  LISTEN needs the direct address. Both connections are made with Deno's own network calls
  (`apps/functions/src/socket.ts`); Node's lose answers over 16 KB there.
- **Small pieces of a stream** can get stuck in the front door until more data comes, so a few empty
  comments follow every message (`apps/api/src/live/sse.ts`).
- **A live stream** ends after 100 seconds, because a function may live 150. Screens come back at
  once and say nothing unless it takes over 2 seconds.
- **Supabase's runtime is not Node.** Its `sign()` gives a signature Apple refuses, so Apple's key
  signs with Web Crypto; its ciphers refuse a `KeyObject`, so they get bytes, and
  don't check the seal when opening, so `secret-box.ts` does. `pnpm --filter @ordorago/functions runtime` checks all our encryption,
  signing and logo reading inside the real runtime, in Docker (CI runs it). Add any new `node:crypto` or `node:zlib` call there.
- **The worker** has no process of its own. Every second the database looks whether something is
  due (`supabase/schedule.sql`) and only then calls `jobs`. The checks that repeat run once a
  minute. A READY is never late: its commit is booked for the end of its 3 seconds.
- **The tables are closed**: row security is on with no rule, and Supabase's public web address for
  tables (Data API) is off. A test keeps it so (`packages/db/test/closed-tables.test.ts`).

## Releasing

Nothing goes live on its own. Release from a clean copy of `main` whose CI run is green. The
server goes first, so the web app never asks for something the API can't answer yet.

```bash
git archive origin/main | tar -x -C <empty folder> && cd <empty folder> && pnpm install --frozen-lockfile
pnpm --filter @ordorago/functions bundle && pnpm --filter @ordorago/functions check
pnpm --filter @ordorago/functions run migrate --remote=qglnroubcuwjcvvwighj --yes
npx supabase@3.8.0 functions deploy --remote=qglnroubcuwjcvvwighj --use-api --yes
vercel link --project ordorago --yes && vercel deploy --prod
```

Then delete the folder (the link writes a token to `.env.local`). Migrations that only add
things can go before the functions, as above; the old version keeps running until the deploy.

The front door changes only with `infra/door`: from a copy of that folder,
`vercel link --project ordorago-api --yes && vercel deploy --prod`.

## Settings

Secrets live in `.env.production` at the repo root on the founder's computer (ignored by git) and
in Supabase. Send a change with
`npx supabase@3.8.0 secrets set --remote=qglnroubcuwjcvvwighj --env-file .env.production --yes`.

| Name | What |
| --- | --- |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `WEB_URL`, `COOKIE_DOMAIN` | sign-in and addresses |
| `RESEND_API_KEY`, `EMAIL_FROM`, `REVIEW_NOTIFY_EMAIL` | email |
| `PUSH_ENCRYPTION_KEY`, `VAPID_*`, `APNS_*` | alerts on phones |
| `ADMIN_EMAILS` | who may open `/admin` (commas between; they sign in with an email code). Without it the page does not exist |
| `REVIEW_BRANCH_IDS` | the App Store review counter (`docs/app-review.md`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_LIVE` | payments; off while missing |
| `POOLER_HOST` | the address of the project's pooler |
| `PROXY_SECRET` | also in the Vercel project `ordorago-api`; change both together |
| `JOBS_SECRET` | also in the database's Vault as `jobs_secret`, next to `jobs_url` |

Losing `PUSH_ENCRYPTION_KEY` makes the saved phone alerts unreadable, and changing the VAPID
pair cuts off every subscribed browser: keep a copy of `.env.production` in a password manager.

Vercel (Production): `API_URL`, `SITE_ORIGIN`, `APP_ORIGIN`, `VAPID_PUBLIC_KEY`. None is secret.
Optional: `ADDRESS_SEARCH_URL` (address suggestions at sign-up, decision 77; empty is off).

## Watching it

- Supabase → Edge Functions → `api` or `jobs` → Logs. `/admin` shows whether alerts are going out.
- Supabase → Organization → Usage: 500,000 function calls a month on the free plan. Alerts and
  live updates stop when they run out, so look before a new restaurant starts.
- The free plan makes no backups and puts a project to sleep after a week without use.

**The alarm** (`.github/workflows/alarm.yml`): four times an hour GitHub asks the website, the
server and, through it, the database. After three failed tries the run fails and GitHub emails
whoever last changed its schedule. GitHub can start it late, and switches it off after 60 days
without a change in the repository. It does not see whether alerts reach phones: the admin panel
shows the state of the worker. To try it: Actions, Alarm, "Run workflow".

## Checking restaurants

New restaurants wait for a check (decision 49): `/admin` on the web app approves, asks for a fix,
refuses or pauses.
