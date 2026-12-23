# Staging

Staging gives real phones an HTTPS address (decisions 32 and 33). Everything runs in
Frankfurt.

| Part | Where | Address |
| --- | --- | --- |
| Web app | Vercel, region `fra1` | `https://staging.<domain>` |
| API + worker | Fly.io app `ordorago-staging`, region `fra` | `https://api.staging.<domain>` |
| Postgres 17 | Neon, AWS Europe Central 1 (Frankfurt) | private |
| Redis | Fly.io app `ordorago-staging-redis`, region `fra`, 1 GB volume | private network only |
| Email | Resend, EU region | sends from a subdomain of `<domain>` |

`<domain>` is your own domain: `ordorago.com` (decision 42). The web app and the API must share it: the API sets the
sign-in cookie for `staging.<domain>` (`COOKIE_DOMAIN`), and the web app's server forwards
it. On free `*.vercel.app` and `*.fly.dev` addresses the staff sign-in cannot work.

Every host under `staging.<domain>` receives the sign-in cookie. Point nothing else there:
no other site, no third-party service, no Vercel branch domains. Email is sent from the
sibling `mail.<domain>` for that reason.

## On and off

Off is the normal state: switch staging on to test a server change, then off again the same
day. While it is off, the staging website opens but signing in and following an order fail.
Neither side touches the live servers.

**On** (Redis first, then the newest `main`):

```bash
fly machine start $(fly machine list -a ordorago-staging-redis -q) -a ordorago-staging-redis
gh workflow run deploy-staging.yml --ref main
fly machine list -a ordorago-staging
```

If the list shows the worker still stopped when the workflow is done, start it with
`fly machine start <id> -a ordorago-staging`.

**Off.** The API machine is removed, not stopped, because Fly wakes a stopped one on any
visit; it holds no data. Redis keeps its volume:

```bash
fly scale count app=0 -a ordorago-staging --yes
fly machine stop $(fly machine list -a ordorago-staging -q) -a ordorago-staging
fly machine stop $(fly machine list -a ordorago-staging-redis -q) -a ordorago-staging-redis
```

## How deploys happen

- **API and worker:** by hand only. The test servers are off by default to save money
  (decision 59), and a merge leaves them off. The `Deploy staging` workflow runs
  `flyctl deploy`: Fly builds the `Dockerfile`, runs the migrations once
  (`release_command`), then replaces the two processes. A failed migration stops the
  deploy and the old version keeps running.
- **Web app:** Vercel builds `main` itself through its Git integration. It does not wait
  for CI, so a broken commit can reach the web app for a few minutes. CI still has to
  pass before anything merges. Vercel only builds commits whose GitHub author is linked to
  the Vercel account (Account Settings → Authentication → GitHub); otherwise it refuses
  with "Git author … must have access to the project". Until that link is back, deploy by
  hand from a clean export of `main`: `git archive main | tar -x -C <empty folder>`, then
  in that folder `vercel link --project ordorago-staging` and `vercel deploy --prod`, and
  delete the folder (the link writes a token to `.env.local`).

## One-time setup

You create the accounts and sign in. Claude can run the commands once you're signed in
on this computer. Secrets never go in the repo or in a chat. Keep them in `.env.staging`
at the repo root: git ignores every `.env.*` file except `.env.example`.

### 1. Neon (Postgres)

1. Create a project: Postgres 17, region **AWS Europe Central 1 (Frankfurt)**.
2. Copy the connection string **without** "Connection pooling" (the host has no
   `-pooler`). The API and the worker keep a few long-lived connections, and the pooler
   is not needed. Keep `?sslmode=require&channel_binding=require` as Neon gives it.
3. Put it in `.env.staging` as `DATABASE_URL=...`.

The worker checks the outbox every half second, so Neon's compute never pauses. On the
free plan the monthly compute hours run out after about three weeks. Stop the worker
when you're not testing (`fly scale count worker=0 --config fly.staging.toml`), or move to
Neon's paid plan.

### 2. Redis on Fly.io (decision 37)

Our own Redis 7.4, next to the API in Frankfurt, reachable only over Fly's private
network. (Upstash's free plan ran out in a day and a half: the job system polls Redis all
the time, and per-command billing punishes that.) After step 5's `fly auth login`:

```bash
fly apps create ordorago-staging-redis
fly volumes create redis_data --app ordorago-staging-redis --region fra --size 1
node -e "console.log('REDIS_PASSWORD=' + require('crypto').randomBytes(32).toString('base64url'))" >> .env.staging
grep '^REDIS_PASSWORD=' .env.staging | fly secrets import --app ordorago-staging-redis --stage
fly deploy --config fly.staging-redis.toml --ha=false
```

Then, in `.env.staging`, set
`REDIS_URL=redis://default:<the REDIS_PASSWORD>@ordorago-staging-redis.internal:6379?family=6`
(`family=6`: Fly's private network is IPv6). The image (`infra/redis/Dockerfile`) keeps
data on the volume (append-only) and never evicts: the READY jobs live in Redis.

### 3. Resend (email)

1. Add the domain `mail.<domain>` in the **EU (Ireland)** region and create the DNS
   records it shows.
2. Create an API key that can only send from that domain.
3. In `.env.staging`: `RESEND_API_KEY=re_...` and
   `EMAIL_FROM=ORDORAGO Staging <login@mail.<domain>>`.

### 4. The rest of `.env.staging`

```
BETTER_AUTH_SECRET=<run: node -e "console.log(crypto.randomBytes(32).toString('base64url'))">
BETTER_AUTH_URL=https://api.staging.<domain>
WEB_URL=https://staging.<domain>
COOKIE_DOMAIN=staging.<domain>
```

`NODE_ENV`, `HOST`, `PORT`, `TRUST_PROXY` and `OUTBOX_POLL_MS` are already in
`fly.staging.toml`. They are not secrets.

### 5. Fly.io (API + worker)

Install flyctl (PowerShell): `iwr https://fly.io/install.ps1 -useb | iex`, then:

```bash
fly auth login
fly apps create ordorago-staging
```

If the name is taken, pick another one and change `app` in `fly.staging.toml` to match.

```bash
fly secrets import --config fly.staging.toml --stage < .env.staging
fly deploy --config fly.staging.toml --ha=false
fly certs add api.staging.<domain> --config fly.staging.toml
```

`fly certs add` prints the DNS records to create for `api.staging.<domain>`. The
certificate is issued once they resolve (`fly certs check api.staging.<domain>`).

Run one API machine only: `--ha=false` stops Fly from adding a second one (the deploy workflow passes it too). Rate limits are kept in
memory, so a second machine would double them. The worker also runs on one machine.

### 5b. Web push keys (Task 15)

Push alerts need an encryption key and a VAPID key pair. Generate them on this computer
and send them straight to Fly and Vercel, without showing them:

```bash
node -e "console.log('PUSH_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64url'))" >> .env.staging
pnpm --filter @ordorago/worker exec web-push generate-vapid-keys --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const k=JSON.parse(s);console.log('VAPID_PUBLIC_KEY='+k.publicKey+'
VAPID_PRIVATE_KEY='+k.privateKey)})" >> .env.staging
echo "VAPID_SUBJECT=mailto:<your email>" >> .env.staging
fly secrets import --config fly.staging.toml < .env.staging
```

Then set `VAPID_PUBLIC_KEY` (the public half only) in Vercel's Production variables. It
is public by design: browsers need it to subscribe.

### 5c. APNs key for the App Clip (Task 20a)

The worker sends App Clip alerts through Apple Push Notification service (APNs). It needs
one key from the Apple Developer site. The key works for every app of the team, and it
does not expire.

1. Open developer.apple.com → Certificates, IDs & Profiles → **Keys** → **+**.
2. Name it `ORDORAGO APNs`, tick **Apple Push Notification service (APNs)**, choose
   **Configure** → Environment **Sandbox & Production**, then Continue → Register.
3. Note the **Key ID** (10 characters) and **Download** the `.p8` file. Apple lets you
   download it **only once**: keep it in your password manager, never in the repository.
4. Add it to `.env.staging` and send it to Fly, without showing it:

```bash
echo "APNS_KEY_ID=<the Key ID>" >> .env.staging
echo "APNS_TEAM_ID=ZDUL8RVQSJ" >> .env.staging
echo "APNS_PRIVATE_KEY=$(base64 -w0 ~/Downloads/AuthKey_<Key ID>.p8)" >> .env.staging
fly secrets import --config fly.staging.toml < .env.staging
```

Then delete the `.p8` from Downloads. The worker logs `APNs is off` at start while the key
is missing. TestFlight and App Store builds use Apple's production service, the default;
set `APNS_URL=https://api.sandbox.push.apple.com` only to test a build run from Xcode.

The web app serves `/.well-known/apple-app-site-association`, which tells iOS that links
to this domain may open the App Clip (`ZDUL8RVQSJ.com.ordorago.app.Clip`). Nothing to
set up for it.

### 5d. TestFlight: the App Clip on your iPhone (Task 20c)

GitHub's Mac builds the app with its App Clip and order card, signs it and uploads it to
TestFlight (`.github/workflows/testflight.yml`). It needs one App Store Connect API key,
and the APNs key from 5c on Fly so the alerts and the card reach the phone.

1. **APNs key:** do 5c if `fly secrets list --config fly.staging.toml` shows no
   `APNS_KEY_ID`.
2. **API key:** appstoreconnect.apple.com → Users and Access → **Integrations** → App
   Store Connect API → **Team Keys** → **+**. Name it `ORDORAGO CI`, access **Admin**
   (automatic signing creates the certificate and profiles). Note the **Issuer ID** above
   the list and the **Key ID**, and **Download** the `.p8` (only once; keep it in your
   password manager). Then, without showing it:

```bash
gh secret set ASC_ISSUER_ID --body "<the Issuer ID>"
gh secret set ASC_KEY_ID --body "<the Key ID>"
base64 -w0 ~/Downloads/AuthKey_<Key ID>.p8 | gh secret set ASC_KEY_P8
```

   Delete the `.p8` from Downloads afterwards.
3. **One iPhone as a device:** automatic signing builds the archive with a development
   profile first, and Apple makes one only when the team has a registered device. On
   Windows, plug the iPhone in, open the **Apple Devices** app, and click the serial
   number until it shows the **UDID**. Add it in developer.apple.com → Devices → **+**
   (platform iOS, name it after the phone). The upload re-signs the build for TestFlight.
4. **First run:** GitHub → Actions → **TestFlight** → Run workflow (branch `main`). It
   registers the app, App Clip and card identifiers with their capabilities, then stops
   at the upload with an error about a missing app: that is expected the first time.
5. **App record:** App Store Connect → Apps → **+** → New App: iOS, name `ORDORAGO` (if
   taken, `ORDORAGO Pager`), primary language English, bundle ID `com.ordorago.app`, SKU
   `ordorago`. Nothing is published by creating it.
6. **Second run** of the workflow: it uploads. Apple processes the build in 5–30 minutes
   and emails you.
7. **TestFlight:** App Store Connect → the app → TestFlight → **Internal Testing** → +
   group `Founders`, add yourself, add the build. On the iPhone, install **TestFlight**
   from the App Store and accept the invitation.
8. **Open the App Clip:** in TestFlight → the build → **App Clip** → add an invocation
   with the URL `https://staging.ordorago.com/r/<counter code>` and title `Counter`. In
   the TestFlight app on the iPhone, open ORDORAGO → App Clips → **Counter**. A real QR
   scan opens it only after the App Clip experience is set up for release (later).

What to check on the iPhone: the alert at READY with the phone locked, the card on the
Lock Screen and in the Dynamic Island (Amber while it is prepared, Lime at READY), "I'm
coming" from the card, and that the card goes away after Collected.

### 6. GitHub (the deploy workflow)

```bash
fly tokens create deploy --config fly.staging.toml --expiry 2160h
```

In the repo's Settings → Environments, create **staging**:

- Under **Deployment branches**, choose "Selected branches" and allow only `main`.
- Add the token as the secret `FLY_API_TOKEN` in that environment.

The token works only for this app, and it expires after 90 days, so renew it then. It can
deploy the app and also reach its machines, which hold the secrets. Rotate it whenever you
rotate `BETTER_AUTH_SECRET`.

### 7. Vercel (web app)

1. Import the GitHub repo. Set **Root Directory** to `apps/web`; Vercel detects Next.js and
   pnpm. Keep **Production Branch** as `main`.
2. Environment variable for Production: `API_URL=https://api.staging.<domain>`. If it's
   missing, the build stops with a message. `LANGUAGE_FLAGS` stays empty for the pilot.
3. Domains: add `staging.<domain>` and create the DNS record Vercel shows.
4. Preview deployments get `*.vercel.app` addresses, which the API does not accept (CORS
   and cookies). Ignore them, or turn them off under Git settings, until previews get their
   own API.

### 7b. DNS records for ordorago.com (GoDaddy)

Created on 2026-12-13 from what Vercel (`vercel domains verify staging.ordorago.com`), Fly
(`fly certs add api.staging.ordorago.com`) and Resend (domain `mail.ordorago.com`, Ireland)
asked for. Names are relative to `ordorago.com`. None of these values is secret.

| Type | Name | Value | For |
| --- | --- | --- | --- |
| CNAME | `staging` | `b373a01a779fc98a.vercel-dns-017.com` | web app |
| A | `api.staging` | `66.241.125.243` | API |
| AAAA | `api.staging` | `2a09:8280:1::1f4:ddb6:0` | API |
| TXT | `resend._domainkey.mail` | the DKIM key Resend shows (`p=MIGfMA0…`) | email signature |
| CNAME | `rsend.mail` | `rsend-euw1.forge.rmta.net` | email sending |
| CNAME | `send.mail` | `send.forge.rmta.net` | email sending |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | email policy |

No MX record: staging only sends email. Check with `fly certs check
api.staging.ordorago.com --config fly.staging.toml`, `vercel domains verify
staging.ordorago.com` and Resend's "Verify" button. Then set the step 4 values to these
addresses, `EMAIL_FROM=ORDORAGO Staging <login@mail.ordorago.com>`, re-import the Fly
secrets, and set `API_URL=https://api.staging.ordorago.com` in Vercel.

### 8. First sign-in

Open `https://staging.<domain>/sign-in` and sign in with your email. Create the
organization and a branch, then print or open its QR code (`/r/<counter code>`) on a
phone.

## Everyday commands

```bash
fly logs --config fly.staging.toml
fly status --config fly.staging.toml
fly scale count worker=0 --config fly.staging.toml
fly scale count worker=1 --config fly.staging.toml
fly secrets import --config fly.staging.toml < .env.staging
```

`fly scale count worker=0` pauses the worker, and `worker=1` starts it again. After
editing `.env.staging`, the last command updates the secrets and restarts the machines.

### When the customer page stays on "Connecting"

Check Redis first: `fly status -a ordorago-staging-redis` and the API log
(`getaddrinfo ENOTFOUND ordorago-staging-redis.internal` means it is down). On 2 December
2026 it had been stopped for a week: the repeating jobs kept every finished run (131,000
of them), Redis outgrew its 256 MB and was killed on every start until Fly gave up. The
worker now deletes finished runs (`scheduleRepeatingJobs`), and Redis should stay near
3 MB. If it ever fills again: `fly machine update <id> --vm-memory 512 -a
ordorago-staging-redis`, start it, find what grew (`redis-cli --scan`), clean it, then
set the memory back to 256.

## Costs (November 2026, roughly)

- Fly.io: two `shared-cpu-1x` machines with 512 MB, about $4–6 a month.
- Neon: free plan with the limit above, or the paid plan from about $5 a month.
- Redis on Fly.io: one `shared-cpu-1x` machine with 256 MB and a 1 GB volume, about $2–3 a month.
- Vercel and Resend: free plans.
