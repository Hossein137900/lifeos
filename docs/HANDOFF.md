# Handoff after prompt 1

## Delivered

- A runnable Next.js 16 modular monolith with Persian/English routes, correct HTML language and direction, self-hosted Vazirmatn, mobile navigation, dark glass styles, 10 palettes, constrained theme editor and device quality controls.
- Better Auth with the official MongoDB adapter, email/password registration, email verification, sign-in/sign-out, password recovery, sessions, Mongo-backed rate limiting, a real local SMTP sink and explicit auth-index setup.
- An owned, idempotent goal/task creation service. Goal, task, outbox event, durable job and receipt are inserted in one MongoDB transaction. A separate worker rechecks owner and resources and writes an in-app notification plus local effect receipt atomically.
- Owner-scoped APIs for goals, tasks, search, notifications, themes, preferences and dead jobs. The dashboard, goals, today, search, explore and settings routes use them. Unimplemented modules have no active links.
- Shared data contracts for all planned models, Decimal utility, local/S3 storage interface, PWA manifest/static asset service worker and per-owner Dexie queue schema.
- Runnable database/worker/mail/doctor/seed scripts and unit, real-replica integration and browser E2E tests.

## Verified in this pass

- `npm run db:setup`: passed against a local replica set.
- `npm run test:unit`: passed (normalization, decimal and contrast).
- `npm run test:integration`: passed against a real temporary replica set, including atomic event/notification and owner deletion behavior.
- `npm run test:e2e`: passed with installed Chrome, including fa/en `lang` and `dir`, login and dashboard accessibility, email verification, password recovery with old-session revocation, sign-out, goal and task creation, search/today, worker notification, persisted custom theme and quality, 320 px viewport and second-account isolation.
- `npm run build`: passed after adding both locale values to `generateStaticParams` and using `instant = false` for request-dependent root/reset routes under the installed Next.js Cache Components workflow.
- `npm run verify`: passed (lint, typecheck, 3 unit tests, 2 real-replica integration tests and production build). `npm run doctor` passed with local MongoDB, auth indexes and SMTP reachable. Registration returned HTTP 503 when the SMTP sink was intentionally stopped, then the sink was restarted.

## Decisions

- Kept the existing root `app/` directory and installed Next.js 16.5.1. No unrelated major Next.js upgrade.
- Local `.env.local` overrides an existing `.env` without changing the existing file. Local tests and seed use the development database only.
- The feature matrix reports partial slices as partial even when their slice-specific tests passed. Model contracts and registry entries alone are not implemented features.
- Local worker and SMTP sink are explicit processes. A production worker, mail transport and durable object store require deployment configuration.

## Next implementation point (prompt 2)

1. Implement full owner-scoped CRUD, link validation and cursor pagination for F01–F12, building on the existing services rather than duplicating business rules in UI/routes.
2. Implement recurrence with Persian/Gregorian calendar semantics and bounded occurrence generation, then durable reminder scheduling. Test month-end, timezone changes and series edits.
3. Implement finance with Decimal128, weighted-average trades, cash-basis budgets, obligation/payment deduplication and transaction-backed source refs. Keep finance online until conflict tests exist.
4. Add private file upload/download with true MIME checks, quota, orphan cleanup and range support; then books, audio, links, shopping and custom collections.
5. Add real offline mutation/replay for the selected modules, account-switch cleanup, conflict UI and sync cursor. Add push only after a real external scheduler/worker and VAPID are configured.
6. Measure bundle size, mobile INP and scroll performance; audit all themes at 320 px and with screen readers. Complete test coverage and update each `FEATURE_MATRIX.json` status independently.

See [RUNBOOK.md](RUNBOOK.md) for commands, [DATA_MODEL.md](DATA_MODEL.md) for schema/index rules and [ARCHITECTURE.md](ARCHITECTURE.md) for boundaries.
