# Architecture and decisions

## Runtime shape

One repository and one modular monolith. The existing root `app/` directory remains the Next.js App Router; moving it would add churn without changing its responsibility. Domain code lives in `src/modules`, shared policy in `src/core`, adapters in `src/integrations`, design in `src/design`, and worker/PWA code in `src/core/jobs` and `src/pwa`.

```mermaid
flowchart LR
  Browser[fa/en browser] --> Route[Next route handlers and server pages]
  Route --> Auth[Better Auth session]
  Route --> Service[Domain service]
  Service --> Repo[Mongo repositories]
  Repo --> Mongo[(Replica set or Atlas)]
  Service --> Outbox[Outbox event + durable job]
  Outbox --> Worker[Separate worker process]
  Worker --> Mongo
  Worker --> Notice[Owned notification + effect receipt]
  Notice --> Route
```

UI and route handlers call the same goal service. The worker consumes persisted event/job documents and rechecks the owner and both linked entities. No browser process, timer or serverless request is expected to stay alive for scheduling.

## Current vertical path

1. Better Auth registers an email/password account, sends verification through SMTP and refuses login until verified. A local SMTP sink receives real mail on port 1025 and displays it on port 8025.
2. `POST /api/goals` derives owner from the server-validated session, validates input with Zod and uses an operation ID for idempotency.
3. `createGoalWithTask` inserts goal, task, outbox event, job and mutation receipt in one MongoDB transaction. A standalone MongoDB instance cannot satisfy this contract.
4. The separate worker atomically claims a due job with a 30-second lease. It retries failures with backoff up to five attempts, then exposes a dead job through owner-scoped `GET /api/jobs/dead`.
5. After rechecking the Better Auth user and both owned records, it inserts the in-app notification and effect receipt and marks the job done in one transaction. Unique indexes prevent duplicate local effects. External push, when added, must be treated as at-least-once delivery.
6. The owner-scoped dashboard reads notifications without public caching. The second account cannot list the first account's goals or update its task.

## Security boundaries

- `requestOwner` reads Better Auth's session from request headers. No request parameter, body or import field can choose another `ownerId`. Every current API query includes the owner filter. A missing or mismatched private resource returns a generic error.
- Mutating application routes require a matching `Origin`. Better Auth handles auth-route CSRF and cookies. Application responses set `Cache-Control: private, no-store`.
- Better Auth handles password hashing, HttpOnly cookie sessions, email verification, sign-out and session revocation. Registration and password-recovery requests check a reachable SMTP transport first; registration also checks the unique email and session-token indexes. `db:setup` creates them deterministically and is repeatable.
- Rate limits are stored in MongoDB. By default, local direct access has a single per-path bucket if no trusted client IP is available. Production ingress must overwrite a configured client-IP header and block direct access; set `AUTH_CLIENT_IP_HEADER`/`AUTH_TRUSTED_PROXIES` only after that is true. Do not trust arbitrary forwarded headers.
- A `StorageAdapter` supports local private files outside `public` and S3-compatible object storage. There is deliberately no file download/upload route yet; real MIME validation, quotas, orphan cleanup and authorized range streaming belong to F20 implementation.
- Custom theme tokens accept only six hex colors. The server rejects text/background and text/surface contrast below 4.5:1. The ten built-in themes share CSS variables; quality mode is device-local and does not remount the app.
- API secrets and SMTP credentials remain server-side. No end-to-end encryption claim is made. `integrationConnections.secretRef` is a contract only; encrypted secret storage is pending.

## Locale and presentation

`app/[locale]/layout.tsx` sets real HTML `lang` and `dir` for `/fa` and `/en`; both values are generated statically for Next.js 16 Cache Components. UI labels come from `src/i18n/text.ts`. The account preference stores locale; the root route uses the local locale cookie. Theme is account-scoped in MongoDB; quality/reduced motion/reduced transparency are device-local. Persian dates use `Intl.DateTimeFormat` with the Persian calendar and Tehran timezone for the current UI. Full timezone choice and recurrence remain phase two.

The self-hosted Vazirmatn font comes from the OFL-licensed `@fontsource/vazirmatn` package. Latin URLs and email inputs set left-to-right direction. The mobile bottom navigation keeps five actions and safe-area space. Reduced-motion/transparency media queries are supported.

## Data, events and jobs

`src/core/models/contracts.ts` exports executable Zod persistence contracts and relation/index/delete metadata for all planned models. Only the goal/task/event/job/notification/preferences/theme subset currently has services. `docs/DATA_MODEL.md` distinguishes installed indexes from planned ones. No unimplemented route is presented as an active user feature.

The Mongo client is shared during development reloads. `db:local` runs a one-node local replica set using `mongodb-memory-server` and stores its files in ignored `.data/mongodb`. Atlas is supported through the same official MongoDB driver URI. `db:setup` verifies a replica set or sharded cluster before creating indexes. The development and integration tests use actual MongoDB transactions.

## Deployment and cost

Base local execution requires no paid service. MongoDB local, local SMTP sink, Next.js and the worker are separate processes. Atlas and S3-compatible storage are deployment options and may incur provider costs; no provider account was created. Serverless hosting must configure a durable external worker or scheduler and S3-compatible storage. This phase does not provision them, so production deployment is not claimed ready.

PWA currently has a web manifest, build-compatible service worker caching only immutable `/_next/static/` assets, and a per-owner Dexie mutation schema. Authenticated HTML and API responses never enter service-worker caches. Offline mutation/replay and selected file caching remain incomplete. PDF, editor and chart libraries are not in the initial bundle.

The design targets a mobile p75 INP of 200 ms and near-60 fps scrolling on a 60 Hz reference device. These are targets; field measurements and bundle budgets are pending.
