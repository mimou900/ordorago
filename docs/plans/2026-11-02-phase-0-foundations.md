# Phase 0 Foundations — plan

> Status: **approved 2026-11-02** with the changes recorded in `docs/open-questions.md`
> (15–18). Each task is expanded into test-first steps when it starts. Work stops after
> each task for review.

**Goal:** a working monorepo where an owner can sign in by magic link, create an
organization and a first branch, and where the order state machine and the
"one transaction = order change + event + outbox" rule exist and are tested.

**Weeks:** 1–2 (roadmap, `docs/blueprint.md` §14).

**Spec:** `CLAUDE.md`, `docs/blueprint.md` §2, §3, §5 (owner settings), §7, §10, §12,
`docs/open-questions.md`.

## Global constraints

- Node 22, pnpm 9, TypeScript `strict` everywhere, ESM only.
- Stack and rules exactly as in `CLAUDE.md`; nothing added without approval.
- Every task ends with `pnpm typecheck && pnpm lint && pnpm test` green, locally and in CI.
- No hard-coded UI text, CSS logical properties only, lime only for READY.
- Secrets only in `.env` (gitignored); `.env.example` kept current.
- EU-only vendors. No hosting in Phase 0: everything runs locally in Docker.

## Out of scope (Phase 1)

Worker, BullMQ, Redis usage, web push, SSE, customer pages, staff queue, counter
screen, PIN switching. Redis runs in Docker Compose from Task 2 so Phase 1 starts clean.

## Repo layout after Phase 0

```
apps/
  api/        Fastify: auth, organizations, branches, health
  web/        Next.js: sign-in, owner onboarding (org + first branch)
packages/
  config/     shared tsconfig, eslint, prettier, vitest presets
  shared/     tokens, i18n messages, Zod schemas, order state machine
  db/         Drizzle schema, migrations, transaction helpers
docs/
docker-compose.yml
.github/workflows/ci.yml
```

## Tasks

### Task 1 — Monorepo tooling

pnpm workspace, Turborepo pipeline (`dev`, `build`, `typecheck`, `lint`, `test`),
`packages/config` with strict tsconfig base, ESLint flat config + typescript-eslint,
Prettier, Vitest. Repo hygiene: `.gitattributes` (LF line endings; git currently
converts to CRLF on this machine), `.editorconfig`, `.nvmrc`, `packageManager` pinned.

**Done when:** `pnpm typecheck lint test` pass on the empty packages; one sample test runs.

### Task 2 — Local services

`docker-compose.yml` with Postgres 17 and Redis 7 (healthchecks, named volumes,
bound to localhost only). `.env.example` with `DATABASE_URL`, `REDIS_URL`,
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `RESEND_API_KEY`, `WEB_URL`, `API_URL`.

**Done when:** `docker compose up -d` gives healthy services; `pnpm services:check`
(in `packages/dev-tools`, no extra dependencies) confirms both answer at the `.env` URLs.

### Task 3 — CI

GitHub Actions on push and PR: install with cache (`pnpm install --frozen-lockfile`,
pnpm version taken from `packageManager`), typecheck, lint, test, and a migration check
(`drizzle-kit check` plus migrate against a Postgres service container).
No deploy job until hosting is chosen.

Dependency security (added 2026-11-02):

- `pnpm audit` job in CI, failing on high and critical advisories
  (`pnpm audit --audit-level high`).
- Dependabot (`.github/dependabot.yml`) opening weekly update PRs for npm packages and for
  GitHub Actions; each goes through CI like any other PR.
- Install scripts stay blocked (`strictDepBuilds`, empty `onlyBuiltDependencies` in
  `pnpm-workspace.yaml`); a Dependabot PR that adds a package with an install script fails
  CI until we decide on it.

**Done when:** CI is green on the Phase 0 branch.

### Task 4 — Shared package: tokens, schemas, state machine

- **Design tokens** from `docs/design.md`: colours, fonts, motion tokens (micro, move,
  reveal, bounce, breathe), radii. Exported as TS constants and a Tailwind preset.
- **Order state machine** (CLAUDE.md rule 1), one module, pure functions, full unit tests:
  - transitions: WAITING→READY, READY→COLLECTED, WAITING|READY→CANCELLED,
    WAITING|READY→EXPIRED; terminal states reject every transition
  - create directly as READY (staff presses READY on an unknown number)
  - acknowledge sets `acknowledged_at` on READY only, never changes status
  - derived view "on the way" = READY + `acknowledged_at`
  - undo rules (CLAUDE.md rule 12):
    - READY is two steps: `requestReady` opens a 3-second pending window and records
      nothing customer-facing; `undoReady` inside the window drops it; `commitReady` at or
      after the window's end performs WAITING→READY and returns the event and outbox
      intent. Committing early, or after an undo, is rejected.
    - `reopen` takes COLLECTED→READY only within 2 minutes of `collected_at`.
    - CANCELLED and EXPIRED have no undo; cancel requires an explicit confirmation flag.
    - Statuses stay WAITING, READY, COLLECTED, CANCELLED, EXPIRED: a pending READY is the
      `ready_pending_until` field on a WAITING order, held by the server (decision 19). The
      delayed commit job itself is Phase 1 (worker); Task 5 adds the column.
  - every transition returns the event to record (`type`, `actor`, `payload`)
  - time is passed in (`now`), never read inside the module, so tests control the clock
- **Number format** validator (range or prefix per branch, decision 9), with tests.
- **Zod schemas** for organization, branch and branch settings (reminder delay, max
  reminders, auto-close hours, number format, languages, pickup text).

**Done when:** state machine has 100% branch coverage, including undo at 2.999 s and
3 s, reopen at 1:59 and 2:01, and cancel without confirmation rejected; schemas and
validator tested.

### Task 5 — Database package

Drizzle schema and first migration for the tables Phase 0 and 1 need:
`organizations`, `branches`, `memberships`, `orders`, `order_events`, `outbox`,
`subscriptions`, `notifications`, `qr_codes`, plus the Better Auth tables.
`pos_connections` and `api_keys` wait for Phase 4.

Constraints in the schema, not only in code: unique active order per
(`branch_id`, `number`, `service_date`) as a partial unique index; `public_token`
unique 128-bit random; foreign keys with sensible cascades; `order_events` append-only.

Transaction helper `applyOrderTransition` that, in **one** transaction, locks the order,
runs the state machine, writes the order, an `order_events` row and an `outbox` row
(CLAUDE.md rule 2).

**Done when:** migrations run clean from zero; integration tests against Docker Postgres
prove the unique index, the 3-writes-or-nothing rule (forced failure rolls back all
three), and concurrent READY taps on one order produce one event.

### Task 6 — API: skeleton, auth, branch setup

Fastify with the Zod type provider, `/v1` prefix, `{code, message}` error format,
request IDs in structured logs (no personal data), rate limits per IP, CORS for the web
origin, `GET /health`.

Better Auth with the magic-link plugin and Drizzle adapter. Resend sends the email; in
development the link is printed to the API log so no Resend key is needed locally.
Secure, HttpOnly, SameSite cookies.

Owner endpoints: create organization, create/update branch (settings from Task 4), list
my branches. Role and branch checks on every staff/owner route (owner, manager, staff),
enforced in one place.

**Done when:** integration tests cover sign-in flow (token issued and consumed once),
every endpoint's happy path, validation errors, and permission denials per role;
`/security-review` run on the diff and findings fixed.

### Task 4b — Recall a READY order ("Not ready yet")

Added 2026-11-03 (decision 28). `recall` in the state machine (READY → WAITING until
COLLECTED, staff only, no dialog), alert cycles (`orders.ready_cycle`, `recalled_at`,
`notifications.cycle`, `correction` kind), migrations through drizzle-kit plus a
backfill of `ready_cycle` for existing orders, the order writer, and metrics helpers
(READY-to-collected from the last READY, recalls per order).

**Done when:** state machine tests (before and after acknowledge, READY again starts
cycle 2, refused after COLLECTED, CANCELLED, EXPIRED and on WAITING, staff only) at
100% coverage; database tests (the transaction, cycle 2 saved, concurrent recall and
collect, notification keys per cycle, the backfill). The endpoint, worker, customer,
staff and counter parts are specified in `docs/blueprint.md` §6 and built with them in
Phase 1.

### Task 7 — Web: shell, i18n, sign-in and onboarding

Next.js App Router with Tailwind using the token preset; `<Logo>` component in CSS
(`docs/design.md`); fonts self-hosted through `next/font` (no runtime Google requests).

next-intl with ICU messages: lt, fr, en complete; the other 10 launch languages present
as files behind a per-language flag in `packages/shared` (off by default, decision 11).
`dir` set per locale, RTL checked with an Arabic test render.

Screens: magic-link sign-in, "check your email", owner onboarding (organization →
first branch with name, timezone, languages, pickup text, number format).
**These get an HTML mockup in `docs/design/` for approval before they are built**
(decision 8 applies to owner screens).

**Done when:** component tests for the screens, an a11y check (axe) with no violations,
the logo renders in both themes, and a manual run-through signs in and creates a
branch end to end.

**Delivered (2026-11-03):** sign-in, check email, business, location and ready screens,
owner dashboard; lt, fr and en messages; component tests with axe; manual run-through in
French from sign-in to a created location. **Moved later:** the 10 draft message files
(written with the native-review work, each behind its flag; the RTL rules are already
enforced by a test that bans physical left/right styling, and `dir` is tested for
Arabic); a light-theme logo (the owner screens are Ink only, so it ships with the first
light screen).

## Dependencies (approved 2026-11-02)

Also approved earlier: Better Auth, Resend, web-push (Phase 1).

| Package | Where | Why |
| --- | --- | --- |
| turbo | root | task pipeline (in the stack) |
| typescript, typescript-eslint, eslint, prettier | root/config | strict TS, lint, format |
| vitest, @vitest/coverage-v8 | root | unit and integration tests |
| drizzle-orm, drizzle-kit | db | ORM and migrations (in the stack) |
| postgres (postgres.js) | db | Postgres driver for Drizzle |
| fastify, @fastify/cors, @fastify/rate-limit, fastify-type-provider-zod | api | API (in the stack) |
| zod | shared | schemas (in the stack) |
| next, react, react-dom, tailwindcss, next-intl | web | web app (in the stack) |
| @testing-library/react, @axe-core/playwright *or* vitest-axe | web | component and a11y tests |

Services: Docker images `postgres:17` and `redis:7` (local only). A Resend account and
API key are needed only when we first send a real email.

## Data model additions (approved 2026-11-02, in `docs/blueprint.md` §3)

1. **`outbox` table** (id, order_id, event_id, kind, created_at, processed_at, attempts).
   Required by rule 2 but missing from the Blueprint table list.
2. **Better Auth tables** (`user`, `session`, `account`, `verification`). Better Auth's
   `user` table replaces the Blueprint's `users`; `memberships.user_id` points to it.
3. **`branches.settings.number_format`**: `{ kind: "range", min, max }` or
   `{ kind: "prefix", prefix, digits }`.

## Branches and commits

- One short branch per task: `task/1-monorepo`, `task/2-local-services`, `task/3-ci`,
  `task/4-shared`, `task/5-db`, `task/6-api`, `task/7-web`.
- Each is merged into `main` by pull request once CI passes. CI only exists from Task 3,
  so the PRs for Tasks 1–2 are checked locally (`pnpm typecheck lint test`).
- Small commits inside each branch, Conventional Commits style (`feat(db): …`).
- After each task: stop, show the changes, wait for the go-ahead.
