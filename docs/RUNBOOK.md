# Local runbook

## Requirements

- Node.js 20.9+ (this repository was verified with Node 26), npm and a modern Chrome browser for Playwright.
- A local transaction-capable MongoDB replica set. `npm run db:local` starts one using `mongodb-memory-server` and may download a MongoDB binary on first use. Alternatively use your own replica set or Atlas. Never point seed or destructive tests at a real database.
- Four long-running terminals for MongoDB, mail sink, worker and Next.js. The local SMTP sink is a real SMTP listener on `127.0.0.1:1025` with a read-only viewer at `http://127.0.0.1:8025`.

## First run (PowerShell)

```powershell
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Replace the example `BETTER_AUTH_SECRET` with a newly generated random value of at least 32 characters. Keep `.env.local` private. Set `MONGODB_URI` to a replica set, `MONGODB_DB` to a development database, `BETTER_AUTH_URL` to the exact local origin, and SMTP settings to the local sink. This workspace already has a local `.env.local`; the pre-existing `.env` was left unchanged. Next.js reads `.env.local` before `.env`.

In separate terminals:

```powershell
npm run db:local
npm run mail:sink
npm run db:setup
npm run doctor
npm run worker:dev
npm run dev
```

Open `http://localhost:3000/fa` or `http://localhost:3000/en`. Register, open the verification link shown in the mail viewer, then sign in. Create a goal and its first task; the worker creates a dashboard notification. `db:setup` is safe to repeat and verifies unique auth indexes. Do not start the app against a standalone MongoDB instance if you expect atomic goal/event writes.

## Seed (optional)

The seed is deliberately limited to database names ending in `_dev` or `_test` and needs an explicitly supplied `SEED_PASSWORD` of at least 12 characters. It creates two separate Better Auth accounts through the library, marks those local test accounts verified, and creates one sample goal for the first account. It does not reset or delete existing data, and it does not print the password.

```powershell
$env:SEED_PASSWORD = '<choose-a-local-test-password>'
npm run db:seed
Remove-Item Env:SEED_PASSWORD
```

## Checks

```powershell
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:e2e
```

`npm run verify` runs lint, typecheck, unit, integration and build. Integration tests start an independent real replica set. Playwright uses the installed Chrome channel and expects the local database, mail sink and worker to be running. If Chrome is not installed, install a compatible browser and adjust `playwright.config.ts`. The Playwright CDN can be unavailable in some regions; the system Chrome channel was verified here. E2E creates unique local test accounts and does not delete them automatically.

## Environment doctor and operations

`npm run doctor` reports MongoDB transaction support, auth secret presence, required auth indexes, SMTP reachability, storage choice, optional VAPID and worker configuration without printing secrets. A signed-in owner can inspect failed jobs at `GET /api/jobs/dead`. The worker retries with backoff and marks jobs dead after five attempts. A dead job is evidence requiring investigation; do not blindly reset production jobs.

The local database files and private uploads live under ignored `.data/`. The service worker caches only immutable build assets. Offline mutations, file uploads, reminders and push are not yet enabled.

## Production prerequisites

Use a real SMTP transport and a high-entropy auth secret; otherwise public registration and password recovery return a configuration error. Use an Atlas or equivalent replica set and run `db:setup`. Configure durable S3-compatible private storage for any file feature. Deploy and monitor the worker as a separate always-on process or scheduler; a serverless Next.js instance alone will not process jobs. Configure a trusted client-IP header only when an ingress overwrites it and direct access is blocked. No paid account or production deployment is provisioned by this phase.
