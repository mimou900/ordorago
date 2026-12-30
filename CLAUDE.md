# ORDORAGO

SaaS that replaces restaurant pagers with the customer's phone. Customers scan a QR,
track their order on a web page, and get alerted when staff press READY. No app install.

Full specs live in `docs/`:
- `docs/blueprint.md` — product scope, architecture, data model, API, roadmap
- `docs/ux.md` — personas, journeys, staff rules, motion and sound, research
- `docs/design.md` — logo, tokens and screen specs (frames and mockups in `docs/design/`)
- `docs/languages.md` — adding a language; `docs/growth.md` — countries, cities, search engines
- `docs/open-questions.md` — decisions taken and still pending; check before starting a feature

Read the relevant section of these files before starting any feature.

This project does not use Lovable. Ignore the Lovable note in the parent folder's `AGENTS.md`.

## Stack (do not change without asking)

- pnpm + Turborepo monorepo, TypeScript strict everywhere
- `apps/web`: Next.js App Router, Tailwind, next-intl (ICU messages)
  - customer app `/r/[code]`, staff dashboard `/staff`, owner settings `/owner`
  - the customer page is a route handler with one small inline script, no React in the
    browser (100 KB budget; decision 31). Its screens live in `apps/web/src/customer/`
- `apps/api`: Fastify + Zod, REST under `/v1`, Server-Sent Events for live updates
- `apps/worker`: jobs for notifications and reminders, kept in the `jobs` table (decision 66)
- `packages/db`: Drizzle ORM + PostgreSQL, migrations only through drizzle-kit
- `packages/shared`: Zod schemas, types, i18n strings, design tokens
- Live updates travel through Postgres itself (LISTEN / NOTIFY); no Redis. Local dev via Docker Compose.
- `apps/functions`: the live server, the API and the worker as two Supabase Edge Functions (decision 74)
- Auth: Better Auth (email code plugin, Drizzle adapter; sessions in our database).
  Email: Resend. Web push: `web-push` (VAPID).
- All hosting and vendors in EU regions: Supabase (server and database), Vercel (web and the
  API's address), Resend (email), Stripe (restaurants' payments).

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
   screen, its "I'm coming" button, the ready numbers on the counter and staff screens
   (decision 64) and the logo's last O.
   One exception, on the public website only: the offers and prices use it as their accent
   (decision 54).
   Never use it for decoration or other buttons; primary buttons elsewhere are
   Pearl on Ink.
   Every screen follows the device's light or dark setting (`darkTheme` / `lightTheme` in
   `packages/shared/src/tokens.ts`). In light mode Ink and Pearl trade places, words use the
   deeper amber and red, and the READY screen stays the same.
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
    READY can be recalled to WAITING until COLLECTED, with no dialog.

## Skills

Use only these skills for ORDORAGO; ignore all other installed skills unless I ask.

| Job | Use | Notes |
| --- | --- | --- |
| Planning a task | writing-plans, then executing-plans | brainstorming only for brand-new features |
| Writing code | test-driven-development, investigate-first, surgical-patch | safe-refactor when restructuring |
| Debugging | systematic-debugging | |
| Finishing a task | verification-before-completion, then requesting-code-review, then finishing-a-development-branch | |
| Database changes | migration | always through drizzle-kit |
| Product UI | frontend-design (main), design-system (tokens), web-design-guidelines | docs/ux.md and brand tokens always win |
| Interaction polish | emil-design-eng, improve-animations, animation-vocabulary | CSS + Web Animations API only; one animation per moment |
| Accessibility | wcag-audit-patterns, then design:accessibility-review | before every UI PR |
| UI copy and docs | design:ux-copy, writing-guidelines, then humanizer | English source text only |
| Performance | core-web-vitals, vercel-react-best-practices, vercel-composition-patterns | 100 KB JS budget on the customer page |
| End-to-end tests | playwright-cli | |
| Security | security-guidance while coding, /security-review before every merge | findings fixed before "done" |
| Code review | code-review, simplify | |
| iOS (Phase 3 only) | write-swift | |

NOT for this project:
- Other design/taste skills (ui-ux-pro-max, design-taste-frontend, apple-design, style-library, awesome-design-md, ui-styling, brand, banner-design) and all 21st.dev skills: they bring their own styles and components that clash with the brand.
- gsap and find-animation-opportunities: extra dependency and extra motion, against our motion rules.
- i18next-localization: we use next-intl.
- shadcn, sonner, Radix/Base UI: no UI library without asking first.
- caveman: keep normal, clear summaries and commit messages.
- firecrawl, video and audio skills: not needed for the app.

LATER, not now:
- Marketing website: SEO plugin, plus taste or 21st skills only there.
- Demo and sales videos: hyperframes, remotion, synthetic-ui-demo, playwright-recording.
- Sonic logo drafts: elevenlabs for quick prototypes only; the final chime is commissioned.

At the start of each task, name the skills you'll use in one line.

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
- Auto-fix may only fix real problems. Never delete, skip or weaken a test, never loosen
  lint, TypeScript or audit settings, and never add ignore comments to make CI pass. If
  the right fix needs one of those, stop and ask.
- Every task branch starts from the latest `main`, after the previous PR is merged. No
  stacked branches.
- Until branch protection is on, never merge a PR unless its latest CI run is green, and
  say so in the merge message.
- Any task touching auth, roles, tokens, public endpoints or payments: run
  `/security-review` in a fresh session or sub-agent that did not write the code, and say
  in the PR which one was used. Findings are fixed before merging.

## Commands

(fill in as the project grows)
- `pnpm dev` — run everything locally
- `pnpm test` — all tests
- `pnpm lint` / `pnpm typecheck`
- `docker compose up -d` — local Postgres (first time: `cp .env.example .env` and set `BETTER_AUTH_SECRET`)
- `pnpm services:check` — confirm Postgres answers at the URL in `.env`
- `pnpm db:reset` — wipe the local dev database, re-apply migrations and seed a demo owner (`owner@ordorago.test`), organization and branch; refuses non-local databases and production
- `pnpm --filter @ordorago/db db:generate` — create a migration after editing `packages/db/src/schema.ts` (never write schema SQL by hand; custom SQL such as triggers uses `drizzle-kit generate --custom`)
- `pnpm --filter @ordorago/db db:migrate` — apply migrations to the database in `DATABASE_URL`
- `pnpm --filter @ordorago/db db:migrate:deploy` — the same without drizzle-kit
- `pnpm --filter @ordorago/functions bundle` / `check` — build the live server's two functions and start them once; the live server and how to release it: `docs/production.md`; keys and accounts: `docs/staging.md`
- Database tests create and drop their own throwaway database; they need `docker compose up -d`
- `pnpm --filter @ordorago/api dev` — run the API on http://localhost:4000 (sign-in codes are printed to its log in development); needs Postgres
- `pnpm --filter @ordorago/api review list` — restaurants waiting to be checked; `review approve <org id> <sent time from the list>` / `review reject <org id>` decides and emails the owners (decision 49; uses `DATABASE_URL`, so run it where the database is)
- `pnpm --filter @ordorago/worker dev` — run the worker (READY commits, pending sweep, outbox reader and live updates); needs Postgres
- `pnpm --filter @ordorago/web dev` — run the web app on http://localhost:3000 (needs the API running; sign in at `/sign-in`). It also rebuilds the customer page's inline script when `src/customer/view.ts` or `client.ts` change; the customer page is `/r/<counter code>` (`/r/demqr234` after `pnpm db:reset`)
- Staff tablet locally: sign in as the owner, open `/owner` → "Screens" and type its 6-digit code at `/tablet` (one use, 10 minutes); or "Use this device instead" (`/staff/setup`), then `/staff`, or choose "Counter screen" for `/staff/counter` or "Order QR screen" for `/staff/order-qr` (the device keeps its key in local storage; revoke with `POST /v1/devices/<id>/revoke`)
- `pnpm lang` — how far each language is; `lang start|sheet|read|live <code>` adds one (docs/languages.md)
- `pnpm format` / `pnpm format:check` — Prettier (Markdown is excluded)
- `pnpm --filter @ordorago/web test:e2e:stack` — the whole product against the real stack (API, worker, Postgres, the web build): a phone, the staff tablet and the counter screen; needs `docker compose up -d` and ports 4000 and 3299 free (it resets the local database through `pnpm --filter @ordorago/db db:seed-e2e`)
- `pnpm --filter @ordorago/ios generate` — rewrite the App Clip's texts (`Localizable.xcstrings`, from the lt/fr/en `customer` messages) and `Brand.swift` (from the tokens) after changing either; CI fails if they drift. The iOS project itself (`apps/ios/project.yml`, XcodeGen) is built and tested only on GitHub's Macs by `.github/workflows/ios.yml`, which runs when `apps/ios/**` changes
- `pnpm --filter @ordorago/web site:screens` — photograph the real product screens again for the website, in lt, fr and en (`public/site/screens`); run it after changing the customer page, the staff queue or the counter screen, on a `pnpm --filter @ordorago/web build` made with the default `API_URL` (ports 4000 and 3298 free, no database needed)
- `pnpm --filter @ordorago/web test:e2e` — the customer page as a phone in Chromium (Chrome, Brave, Edge, Samsung), WebKit (Safari, every iPhone browser) and Firefox, against a fake API; first time: `pnpm --filter @ordorago/web exec playwright install chromium firefox webkit`

## Progress

Roadmap and gates: `docs/blueprint.md` §14.

- [x] Phase 0 Foundations (weeks 1–2): monorepo, CI, Docker, database schema, state machine, auth, branch setup, i18n + tokens. Done 2026-11-04 (PRs #1–#11); moved later: the 10 draft language files (with native review) and a light-theme logo
- [ ] Phase 1 MVP (weeks 3–8): customer app, staff queue, SSE, worker + web push, pager mode, counter screen
  - [x] Languages from one list, country pages, search engines and AI assistants (2026-12-28, decision 89)
  - [x] Restaurant accounts (2026-12-15): sign-in with a 6-digit email code (#86), restaurants checked by ORDORAGO before they take orders (#89), setup guide on `/owner` and owner pages checked on phones (#90)
  - [x] Easier sign-up (2026-12-28, decision 88): two short pages, a film while we check, then a list of three things that disappear when done
  - [x] QR code after approval, free days first, branded emails, admin refund and delete (2026-12-26, decisions 78–82)
  - [x] Order QR screen (2026-12-22, decision 56): a tablet facing the customer shows the code of their own order; staff type the number or ORDORAGO gives it, as the owner chooses. The iPhone app and App Clip read the code from version 1.1 (not in the App Store yet; 1.0 asks for the number)
  - [ ] New restaurant area (decisions 61 to 65, `docs/plans/2026-12-24-restaurant-area.md`): counter screen (#119) and staff screen built; next is one printed code
  - [x] Plan and card while signing up (decision 71), off until the Stripe keys are set on the new server
  - [x] Real customers only (decision 72): only orders the counter added, and only phones inside if the owner wants; needs the new server
  - [x] The restaurant's own logo on Personalised (decision 73); needs the new server and Stripe
  - [x] The customer scans first (2026-12-30, decisions 91 and 93): the way every new restaurant works, also with the iPhone app of today; its own words for it come with its next update
  - [x] The customer pages are the restaurant's own drawn shop (2026-12-30, decision 92)
- [ ] Gate "pilot-ready": full flow works on every device in the test matrix
- [ ] Phase 2 Pilot (weeks 9–12): 3–5 restaurants in LT and FR, before/after data, Stripe
- [ ] Gate "real usage": 3 restaurants use it every service for 2 weeks
- [ ] Phase 3 iOS (weeks 13–20): staff app, App Clip, Live Activity
- [ ] Gate "App Store": review passed
- [ ] Phase 4 Scale (week 21+): Integration API, first POS, analytics, Wallet pass
