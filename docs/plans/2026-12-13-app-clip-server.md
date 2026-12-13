# App Clip, server side (Task 20a) Implementation Plan

> **For agentic workers:** use executing-plans to work through this plan task by task.
> Steps use checkboxes (`- [ ]`).

**Goal:** the server is ready for the App Clip. ordorago.com tells iOS which App Clip
opens `/r/…` links. The App Clip can register its APNs device token for an order. The
worker sends READY, re-alerts, corrections and cancelled to that token through Apple
Push Notification service (APNs), on the same path web push already uses.

**Architecture:** APNs is a second way of sending inside the existing push alerts
(`apps/worker/src/push.ts`). The same notifications rows, claims, retries, stale checks
and the verification push are reused; only the transport differs per subscription
channel (`webpush` or `appclip`). The transport is Node's built-in `node:http2` and
`node:crypto` (an ES256 JWT, cached for 50 min), so no new dependency.

**Tech stack:** Fastify + Zod (API), BullMQ worker, Drizzle/Postgres, Next.js route
handler (web), Vitest.

**Spec:** `docs/blueprint.md` §8 (iOS App Clip), §6 (alerts), §7 (subscriptions
endpoint); decisions 36, 41, 42, and decision 43 below.

## Global constraints

- Rule 2: only the worker sends; the API only stores the token and queues verification.
- Rule 3: notifications are idempotent (order, kind, cycle, seq, attempt); requested,
  provider_accepted and failed are recorded separately.
- Rule 4: device tokens are sealed with `PUSH_ENCRYPTION_KEY` and deleted 24 h after
  the order closes (`packages/db/src/retention.ts` already deletes every channel).
- No new dependency and no data model change: `subscription_channel` already has
  `appclip`.
- Team ID `ZDUL8RVQSJ`; App Clip bundle ID `com.ordorago.app.Clip` (decision 42).
- TestFlight and App Store builds use APNs **production**
  (`https://api.push.apple.com`). The sandbox host is only for builds run from Xcode.
- This touches a public endpoint and tokens, so `/security-review` runs in a fresh
  sub-agent before merge.

---

### Task 1: The App Clip link file on the web app

**Files:**
- Create: `apps/web/src/app/.well-known/apple-app-site-association/route.ts`
- Create: `packages/shared/src/apple.ts` (exports `APPLE_TEAM_ID`, `APP_CLIP_BUNDLE_ID`,
  `APP_BUNDLE_ID`), plus its export in `packages/shared/package.json`
- Test: `apps/web/src/app/.well-known/apple-app-site-association/route.test.ts`

- [ ] Write the failing test. GET returns status 200, `content-type: application/json`,
  no redirect, and this body:
  `{"appclips":{"apps":["ZDUL8RVQSJ.com.ordorago.app.Clip"]},"applinks":{"details":[]}}`.
- [ ] Run it and see it fail.
- [ ] Implement it: `export const dynamic = "force-static"`, return `Response.json(body)`.
- [ ] Run it and see it pass. Check that `next build` serves the file at
  `/.well-known/apple-app-site-association` with no `.json` extension.
- [ ] Commit: "App Clip link file for ordorago.com".

### Task 2: The App Clip registers its token

**Files:**
- Modify: `packages/shared/src/push.ts` (`subscribeBodySchema` becomes a union)
- Modify: `apps/api/src/routes/public.ts:277-396` (the subscriptions route)
- Test: `packages/shared/src/push.test.ts`, `apps/api/test/public-push.test.ts` (or the
  existing push route test file)

**Interfaces produced:** the request body is one of:
`{ channel?: "webpush", subscription, locale }` (unchanged; old pages keep working) or
`{ channel: "appclip", deviceToken: string, locale }`, where `deviceToken` is
64–200 lowercase hex characters.

- [ ] Write the failing tests:
  - the schema accepts both shapes and refuses a token that isn't hex;
  - the route stores an `appclip` row with the token sealed (the token never appears in
    the database in plain text);
  - registering again with the same token doesn't create a second row;
  - the limits still hold: 10 per order, and the same token can follow at most
    `MAX_OPEN_ORDERS_PER_ENDPOINT` open orders;
  - closed orders get a 409;
  - a verification job is queued.
- [ ] Run them and see them fail.
- [ ] Implement it. The route branches on `channel`. The sealed value is
  `JSON.stringify({ deviceToken })` and the `endpointHash` is
  `endpointHash(pushKey, "apns:" + deviceToken)`. The transaction, the locks and the
  make-room order stay as they are, with the channel as a variable instead of the
  literal `"webpush"`.
- [ ] Run them and see them pass. Commit: "The App Clip registers its APNs token".

### Task 3: The APNs sender

**Files:**
- Create: `apps/worker/src/apns.ts`
- Modify: `apps/worker/src/env.ts`. All of these are optional together; with none set,
  APNs is off:
  - `APNS_KEY_ID`
  - `APNS_TEAM_ID`
  - `APNS_PRIVATE_KEY` (the `.p8` contents)
  - `APNS_TOPIC` (default `com.ordorago.app.Clip`)
  - `APNS_URL` (default `https://api.push.apple.com`)
- Modify: `.env.example`
- Test: `apps/worker/src/apns.test.ts`, run against a local `http2.createServer()`
  (h2c) that records requests

**Interfaces produced:**
```ts
export interface ApnsMessage {
  title: string; body: string; ttlSeconds: number;
  priority: 10 | 5; collapseId: string; pushType: "alert" | "background";
}
export type ApnsSend = (deviceToken: string, message: ApnsMessage) => Promise<void>;
export function apnsSender(config: {
  keyId: string; teamId: string; privateKey: string; topic: string; url: string;
}): ApnsSend & { close(): void };
// Throws PushSendError(status) from push.ts, the same error web push throws;
// the APNs reason (e.g. "BadDeviceToken") is logged, never the token.
```

- [ ] Write the failing tests against the fake server. They check:
  - the path is `/3/device/<token>`;
  - the headers are `authorization: bearer <jwt>`, `apns-topic`, `apns-push-type`,
    `apns-priority`, `apns-expiration` and `apns-collapse-id`;
  - the JWT header is `{alg:"ES256",kid}`, its claims are `{iss:teamId,iat}`, and its
    signature verifies with the public key;
  - the same JWT is reused within 50 minutes and a new one is made after;
  - the alert body is `{"aps":{"alert":{title,body},"sound":"default","interruption-level":"active"}}`;
  - status 410 throws `PushSendError(410)` and 400 throws `PushSendError(400)`;
  - one HTTP/2 connection is reused across sends.
- [ ] Run them and see them fail.
- [ ] Implement it:
  - sign with `crypto.sign("sha256", data, { key, dsaEncoding: "ieee-p1363" })`;
  - keep one `http2.connect(url)` session and reconnect it when it closes;
  - time out each request after 10 s.
- [ ] Run them and see them pass. Commit: "APNs sender with token authentication".

### Task 4: Alerts go to App Clips too

**Files:**
- Modify: `apps/worker/src/push.ts`:
  - `recipients()` takes channel in (`webpush`, `appclip`);
  - `alert()` and `verify()` pick the transport by `subscription.channel`.
- Modify: `apps/worker/src/main.ts` (build `apnsSender` when configured; close it on
  shutdown)
- Test: `apps/worker/test/push*.test.ts` (the existing alert tests, plus App Clip cases
  with a fake `ApnsSend`)

- [ ] Write the failing tests:
  - READY reaches an App Clip token and a web push phone on the same order;
  - re-alerts and the correction follow the same rules for both;
  - App Clip messages use the shared `pushMessage` texts in the subscription's locale;
  - APNs 410 (Unregistered) and 400 (BadDeviceToken) revoke the subscription and clear
    its token;
  - a 5xx or a network error is retried up to `MAX_ATTEMPTS`;
  - with APNs not configured, App Clip rows are marked failed (`apns_off`) once and web
    push is untouched;
  - verification sends a background push (`pushType: "background"`, priority 5, no
    alert) and a 400 or 410 deletes the row.
- [ ] Run them and see them fail.
- [ ] Implement it. Commit: "READY alerts reach the App Clip through APNs".

### Task 5: Docs, checks, review

- [ ] `docs/open-questions.md`: decision 43, recorded 2026-12-13:
  - the iOS app is built on GitHub Actions macOS runners, with no Mac;
  - XcodeGen generates the Xcode project;
  - App Store Connect is set up as an individual now;
  - the server side comes first.
- [ ] `docs/staging.md`: how to create the APNs key in the Apple Developer site
  (Certificates, IDs & Profiles → Keys → APNs, environment "Production") and how to load
  the `.p8` into Fly secrets with a pipe, without showing it.
- [ ] `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test`.
- [ ] `/security-review` in a fresh sub-agent; fix its findings.
- [ ] PR "Task 20a: App Clip server side"; merge once CI is green.

**Not in this task:**
- the iOS project and the GitHub Mac build (Task 20b);
- TestFlight (Task 20c);
- the Live Activity (`liveactivity` channel, Task 20d).
