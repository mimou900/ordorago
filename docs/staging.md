# Accounts and keys

How each outside account was set up, and how to make its keys again. The live server itself:
`docs/production.md`. There are no test servers any more (decision 74): test on your own
computer (`pnpm --filter @ordorago/web test:e2e:stack`), or on a second Supabase project set up
the same way. The first ones ran on Fly.io and Neon (decisions 32 to 37); this file's history
has their steps.

You create the accounts and sign in. Claude can run the commands once you're signed in on this
computer. Secrets never go in the repo or in a chat. Keep them in `.env.production` at the repo
root: git ignores every `.env.*` file except `.env.example`. Where a step below says "send the
settings", use the command in `docs/production.md`, "Settings".

### 3. Resend (email)

1. Add the domain `mail.<domain>` in the **EU (Ireland)** region and create the DNS
   records it shows.
2. Create an API key that can only send from that domain.
3. In `.env.production`: `RESEND_API_KEY=re_...` and
   `EMAIL_FROM=ORDORAGO <login@mail.<domain>>`.

### 5b. Web push keys (Task 15)

Push alerts need an encryption key and a VAPID key pair. Generate them on this computer
and send them on without showing them:

```bash
node -e "console.log('PUSH_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64url'))" >> .env.production
pnpm --filter @ordorago/worker exec web-push generate-vapid-keys --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const k=JSON.parse(s);console.log('VAPID_PUBLIC_KEY='+k.publicKey+'
VAPID_PRIVATE_KEY='+k.privateKey)})" >> .env.production
echo "VAPID_SUBJECT=mailto:<your email>" >> .env.production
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
4. Add it to `.env.production` without showing it, then send the settings:

```bash
echo "APNS_KEY_ID=<the Key ID>" >> .env.production
echo "APNS_TEAM_ID=ZDUL8RVQSJ" >> .env.production
echo "APNS_PRIVATE_KEY=$(base64 -w0 ~/Downloads/AuthKey_<Key ID>.p8)" >> .env.production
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
and the APNs key from 5c on the server so the alerts and the card reach the phone.

1. **APNs key:** do 5c if the list of the server's settings shows no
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
   with the URL `https://ordorago.com/r/<counter code>` and title `Counter`. In
   the TestFlight app on the iPhone, open ORDORAGO → App Clips → **Counter**. A real QR
   scan opens it only after the App Clip experience is set up for release (later).

What to check on the iPhone: the alert at READY with the phone locked, the card on the
Lock Screen and in the Dynamic Island (Amber while it is prepared, Lime at READY), "I'm
coming" from the card, and that the card goes away after Collected.

### 7b. DNS records for ordorago.com (GoDaddy)

Names are relative to `ordorago.com`. None of these values is secret.

| Type | Name | Value | For |
| --- | --- | --- | --- |
| TXT | `resend._domainkey.mail` | the DKIM key Resend shows (`p=MIGfMA0…`) | email signature |
| CNAME | `rsend.mail` | `rsend-euw1.forge.rmta.net` | email sending |
| CNAME | `send.mail` | `send.forge.rmta.net` | email sending |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | email policy |

No MX record: we only send email. Check with Resend's "Verify" button. The website's and the
server's own records: `docs/production.md`.
