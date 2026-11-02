# ORDORAGO

SaaS that replaces restaurant pagers with the customer's phone. Customers scan a QR,
track their order on a web page, and get alerted when staff press READY. No app install.

Full specs live in `docs/`:
- `docs/blueprint.md` — product scope, architecture, data model, API, roadmap
- `docs/ux.md` — personas, journeys, staff rules, motion and sound, research
- `docs/design.md` — logo, tokens and screen specs (frames and mockups in `docs/design/`)
- `docs/open-questions.md` — decisions taken and still pending; check before starting a feature

Read the relevant section of these files before starting any feature.

This project does not use Lovable. Ignore the Lovable note in the parent folder's `AGENTS.md`.

## Stack (do not change without asking)

- pnpm + Turborepo monorepo, TypeScript strict everywhere
- `apps/web`: Next.js App Router, Tailwind, next-intl (ICU messages)
  - customer app `/r/[code]`, staff dashboard `/staff`, owner settings `/owner`
- `apps/api`: Fastify + Zod, REST under `/v1`, Server-Sent Events for live updates
- `apps/worker`: BullMQ jobs for notifications and reminders
- `packages/db`: Drizzle ORM + PostgreSQL, migrations only through drizzle-kit
- `packages/shared`: Zod schemas, types, i18n strings, design tokens
- Redis for pub/sub and queues. Local dev via Docker Compose.
- Auth: Better Auth (magic-link plugin, Drizzle adapter; sessions in our database).
  Email: Resend. Web push: `web-push` (VAPID).
- All hosting and vendors in EU regions. Hosting shortlist (decide at the end of
  Phase 1): Vercel (web), Fly.io (API + worker), Neon (Postgres), Upstash (Redis).

## Non-negotiable rules

1. The order state machine lives in one module with full unit tests:
   WAITING -> READY -> COLLECTED, plus CANCELLED and EXPIRED.
   "Acknowledged" is a timestamp, not a status. "On the way" = READY with
   `acknowledged_at` set.
2. Every state change is written in one DB transaction with an `order_events` row
   and an outbox row. Notifications are sent only by the worker reading the outbox.
3. Notification jobs are idempotent (order, kind, channel, attempt). Record
   requested, provider_accepted and failed separately. provider_accepted is not "seen".
4. Customer data is minimal: no names, no accounts. Push endpoints and phone numbers
   are encrypted and deleted 24h after the order closes.
5. No hard-coded UI text. Every string goes through next-intl. Launch languages:
   lt, fr, en, ru, pl, uk, ar, es, pt, de, it, lv, et. For the pilot only lt, fr and
   en are live; the other 10 are machine drafts behind a per-language feature flag,
   switched on after native review. Arabic is right-to-left: use CSS logical
   properties only. Never build sentences by concatenation.
6. Accessibility: WCAG 2.2 AA, touch targets >= 44px (staff >= 64px),
   READY announced via aria-live.
7. Motion: animate only transform and opacity, respect prefers-reduced-motion,
   one animation per moment. Sound via Web Audio API, unlocked by the first tap,
   always with a visible mute button.
8. Brand tokens: Ink #14161F, Pearl #F6F4EE, Signal Lime #C8F031, Amber #F2B64D
   (preparing), Coral #FF5A4E (errors). Lime only ever means READY: the READY
   screen, its "I'm coming" button, counter-screen numbers and the logo's last O.
   Never use it for decoration or other buttons; primary buttons elsewhere are
   Pearl on Ink.
   Fonts: Outfit (headings, numbers), Inter (UI); Noto Sans Arabic / SC fallbacks.
9. The customer page must recover after the phone is locked: on visibilitychange,
   refetch status first, then reconnect SSE.
10. Never show fake progress or invented countdowns. Only real data.
11. Basic mode: same branch + number + service day = one shared order that several
    phones can follow. Numbers outside the branch's configured format are rejected.
    Orders expire at the branch's auto-close time.
12. Undo: READY is held for a 3-second undo window on the server
    (`ready_pending_until` on a WAITING order, committed by a delayed job) and only then
    commits (order, event and outbox written, customer alerted). Customers and the
    counter screen never see the pending state. COLLECTED can go back to READY for
    2 minutes. CANCELLED has no undo and is the only action with a confirmation dialog.

## Skills: pick the best one for every task

Before starting any task, check which installed skills apply, use every one that
fits, and say in one line which skills you are using and why. If a task needs a
skill that is not installed, tell me which one to install instead of guessing.

| Task | Skill to use |
| --- | --- |
| Any product UI: screens, components, layout, animation, visual polish | frontend-design |
| Marketing site only (never the app) | design-taste-frontend (taste-skill) |
| Any code touching auth, tokens, input, APIs, payments, personal data | security-guidance, then run /security-review on the diff before I commit |
| Any text a human reads: UI copy, emails, notifications, landing page, docs | humanizer (English source text only; translations are reviewed by native speakers) |
| Planning a bigger feature, test-first work | writing-plans, test-driven-development (partial superpowers) |
| Creating a new reusable workflow for this repo | skill-creator |

Rules for skills:
- UI work must still follow docs/ux.md and the brand tokens above; a skill never overrides them.
- humanizer never touches code, i18n keys, product names or technical terms.
- Security findings are fixed before the feature counts as done.

## How we work

- Plan first: propose a short plan and wait for approval before writing code.
- New screens (staff, counter, owner) get an HTML mockup in `docs/design/` for
  approval before they are built.
- One feature per session. Small commits with clear messages.
- One short branch per task (e.g. `task/1-monorepo`), merged into `main` through a pull
  request once CI passes. Stop after each task and show the changes before continuing.
- Write tests with every feature. Run typecheck, lint and tests before saying done.
- Ask before adding a dependency, a new service, or changing the data model.
- Never commit secrets. Use `.env` (gitignored) and keep `.env.example` updated.
- After finishing a feature, update the "Progress" list below.

## Commands

(fill in as the project grows)
- `pnpm dev` — run everything locally
- `pnpm test` — all tests
- `pnpm lint` / `pnpm typecheck`
- `docker compose up -d` — local Postgres + Redis

## Progress

Roadmap and gates: `docs/blueprint.md` §14.

- [ ] Phase 0 Foundations (weeks 1–2): monorepo, CI, Docker, database schema, state machine, auth, branch setup, i18n + tokens
- [ ] Phase 1 MVP (weeks 3–8): customer app, staff queue, SSE, worker + web push, pager mode, counter screen
- [ ] Gate "pilot-ready": full flow works on every device in the test matrix
- [ ] Phase 2 Pilot (weeks 9–12): 3–5 restaurants in LT and FR, before/after data, Stripe, SMS
- [ ] Gate "real usage": 3 restaurants use it every service for 2 weeks
- [ ] Phase 3 iOS (weeks 13–20): staff app, App Clip, Live Activity
- [ ] Gate "App Store": review passed
- [ ] Phase 4 Scale (week 21+): Integration API, first POS, analytics, Wallet pass
