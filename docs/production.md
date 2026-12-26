# Production (live)

The servers real restaurants and the App Store app use (decision 52). Everything runs in
Frankfurt and has its own database, Redis and keys. It shares three things with staging: the
Fly organization's private network (each Redis has its own password), the Resend key, and the
Apple push key.

| Part | Where | Address |
| --- | --- | --- |
| Website, counter QR links | Vercel project `ordorago`, region `fra1` | `https://ordorago.com` |
| Web app (customers, staff, owners) | the same Vercel project | `https://app.ordorago.com` |
| API + worker | Fly.io app `ordorago-api`, region `fra` | `https://api.app.ordorago.com` |
| Postgres 17 | Neon project `ordorago-production`, Frankfurt | private |
| Redis | Fly.io app `ordorago-redis`, region `fra`, 1 GB volume | private network only |
| Email | Resend, `mail.ordorago.com`, shared with staging | sends as `login@mail.ordorago.com` |

QR codes and stands print `ordorago.com/r/<code>`. A browser that opens one moves to
`app.ordorago.com`, the only address the API accepts (`apps/web/src/lib/origins.ts`). On an
iPhone the App Clip opens from either address.

Every host under `app.ordorago.com` receives the sign-in cookie. Point nothing else there.

## Releasing

Nothing goes live on its own: a merge to `main` updates only the staging website. For a
change to the API or the worker, switch the staging servers on and check it there first
(`docs/staging.md`, "On and off"). Then release from a clean copy of `main` whose CI run is
green. The API goes first, so the web app never asks for something the API can't answer yet.

```bash
git archive origin/main | tar -x -C <empty folder> && cd <empty folder>
fly deploy --config fly.production.toml --ha=false
vercel link --project ordorago --yes && vercel deploy --prod
```

Then delete the folder (the link writes a token to `.env.local`). Migrations run once as
Fly's release step; a failed one stops the deploy and the old version keeps running.

Release the API when no restaurant is open: the first release with the `jobs` table (decision 66),
and going back from it, leaves alerts already waiting in Redis unsent. READY itself is not lost.

Redis changes only with `infra/redis/`: `fly deploy --config fly.production-redis.toml --ha=false`.

## Settings

Secrets live in `.env.production` at the repo root on the founder's computer (ignored by
git) and on Fly. Send a change with `fly secrets import -a ordorago-api < .env.production`.
They are the same names as staging (`docs/staging.md`); `REDIS_PASSWORD` goes to
`ordorago-redis` only, and `REDIS_URL` holds the same password. `REVIEW_BRANCH_IDS` is the App Store
review counter (`docs/app-review.md`). `ADMIN_EMAILS` lists who may open `/admin` (commas between
addresses; they sign in with an email code). Without it the page does not exist.

Losing `PUSH_ENCRYPTION_KEY` makes the saved phone alerts unreadable, and changing the VAPID
pair cuts off every subscribed browser: keep a copy of `.env.production` in a password manager.

Vercel (Production): `API_URL`, `SITE_ORIGIN`, `APP_ORIGIN`, `VAPID_PUBLIC_KEY`. None is secret.

## Checking restaurants

Once `ADMIN_EMAILS` is set, use `/admin` on the web app: approve, ask for a fix, refuse, pause.
The commands below do the same without it.

New restaurants wait for a check (decision 49). Run it on the live machine:

```bash
fly ssh console -a ordorago-api -C "node apps/api/src/cli/review.ts list"
fly ssh console -a ordorago-api -C "node apps/api/src/cli/review.ts approve <org id>"
```
