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

UI and route handlers call shared domain services. The worker consumes persisted event/job documents, extends recurrence horizons, delivers reminders and browser Push, and performs account purges. It rechecks the owner and relevant linked entities. No browser process, timer or serverless request is expected to stay alive for durable scheduling.

## Current vertical path

1. Better Auth registers an email/password account, sends verification through SMTP and refuses login until verified. A local SMTP sink receives real mail on port 1025 and displays it on port 8025.
2. `POST /api/goals` derives owner from the server-validated session, validates input with Zod and uses an operation ID for idempotency.
3. `createGoalWithTask` inserts goal, task, outbox event, job and mutation receipt in one MongoDB transaction. A standalone MongoDB instance cannot satisfy this contract.
4. The separate worker atomically claims a due job with a 30-second lease. It retries failures with backoff up to five attempts, then exposes a dead job through owner-scoped `GET /api/jobs/dead`.
5. After rechecking the Better Auth user and both owned records, it inserts the in-app notification and effect receipt and marks the job done in one transaction. Unique indexes prevent duplicate local effects. Web Push is a separate at-least-once delivery with per-subscription receipts and retries.
6. The owner-scoped dashboard reads notifications without public caching. The second account cannot list the first account's goals or update its task.

## Security boundaries

- `requestOwner` reads Better Auth's session from request headers. No request parameter, body or import field can choose another `ownerId`. Every current API query includes the owner filter. A missing or mismatched private resource returns a generic error.
- Mutating application routes require a matching `Origin`. Better Auth handles auth-route CSRF and cookies. Application responses set `Cache-Control: private, no-store`.
- Better Auth handles password hashing, HttpOnly cookie sessions, email verification, sign-out and session revocation. Registration and password-recovery requests check a reachable SMTP transport first; registration also checks the unique email and session-token indexes. `db:setup` creates them deterministically and is repeatable.
- Rate limits are stored in MongoDB. By default, local direct access has a single per-path bucket if no trusted client IP is available. Production ingress must overwrite a configured client-IP header and block direct access; set `AUTH_CLIENT_IP_HEADER`/`AUTH_TRUSTED_PROXIES` only after that is true. Do not trust arbitrary forwarded headers.
- A `StorageAdapter` supports local private files outside `public` and S3-compatible object storage. F20 now has authenticated upload and ranged download, magic-byte validation, a per-owner quota and orphan cleanup. The S3 path still needs deployment testing.
- Custom theme tokens accept only six hex colors. The server rejects text/background and text/surface contrast below 4.5:1. The ten built-in themes share CSS variables; quality mode is device-local and does not remount the app.
- API secrets and SMTP credentials remain server-side. No end-to-end encryption claim is made. `integrationConnections.secretRef` is a contract only; encrypted secret storage is pending.

## Locale and presentation

`app/[locale]/layout.tsx` sets real HTML `lang` and `dir` for `/fa` and `/en`; both values are generated statically for Next.js 16 Cache Components. UI labels come from `src/i18n/text.ts` or bilingual module copy. The account preference stores locale and timezone; the root route uses the local locale cookie. Theme is account-scoped in MongoDB; quality/reduced motion/reduced transparency are device-local. Calendar and task recurrence support Persian and Gregorian rules with a stored timezone and bounded occurrence generation.

The calendar month grid follows the Persian month in `/fa` and the Gregorian month in `/en`. Its official occasion and holiday markers come from the server-only Persian Calendar monthly API through the authenticated `/api/calendar/holidays` route. The route accepts at most 42 days, validates Gregorian and Shamsi dates returned by the provider, and never forwards account data. Month responses are cached for six hours, with a seven-day stale fallback during a provider outage. Provider descriptions are displayed in their original Persian text with source attribution; personal plans for the selected day appear in the same detail card and remain available if the provider fails. This source supplies holiday descriptions, not a complete catalogue of non-holiday observances.

The self-hosted Vazirmatn font comes from the OFL-licensed `@fontsource/vazirmatn` package. Latin URLs and email inputs set left-to-right direction. The mobile bottom navigation keeps five actions and safe-area space. Reduced-motion/transparency media queries are supported.

Shared glass controls in `src/components/ui/GlassSelect.tsx`, `GlassTemporalInput.tsx`, `GlassDateTimeInput.tsx` and `GlassColorInput.tsx` present themed menus, Persian/Gregorian date grids, time columns and a hex palette. Selects retain a visually hidden native value carrier for FormData and constraint validation; users interact with the custom combobox. Temporal controls submit ISO values through text inputs and validate real dates and times. `FormFieldFeedback` intercepts native constraint failures, places bilingual guidance beside the invalid field and clears it after correction. Network and operation failures remain form-level messages when no individual field is responsible. All floating menus share `ControlPopover`, keyboard dismissal and a mobile sheet layout. CSS motion uses opacity and transforms, while blur is concentrated on navigation and floating layers; device quality, reduced motion and reduced transparency preferences still control the effect.

## Data, events and jobs

`src/core/models/contracts.ts` exports the baseline Zod persistence catalog. Prompt-two domain services now cover the routes listed in `docs/FEATURE_MATRIX.json`; per-service schemas and indexes are the executable source for those features. Shared mutation receipts guard retries, while owner filters and reference checks prevent cross-account links. The matrix keeps partially implemented features marked partial.

The Mongo client is shared during development reloads. `db:local` runs a one-node local replica set using `mongodb-memory-server` and stores its files in ignored `.data/mongodb`. Atlas is supported through the same official MongoDB driver URI. `db:setup` verifies a replica set or sharded cluster before creating indexes. The development and integration tests use actual MongoDB transactions.

## Deployment and cost

Base local execution requires no paid service. MongoDB local, local SMTP sink, Next.js and the worker are separate processes. Atlas and S3-compatible storage are deployment options and may incur provider costs; no provider account was created. Serverless hosting must configure a durable external worker or scheduler and S3-compatible storage. This phase does not provision them, so production deployment is not claimed ready.

PWA has a web manifest and a service worker caching only immutable `/_next/static/` assets. Authenticated HTML and API responses never enter shared caches. The manifest keeps `/` as its stable start URL and app ID, so the existing locale/session redirect opens the home dashboard for a signed-in user and the login page for a signed-out user. The localized root layout renders a mobile standalone launch overlay with Persian/English copy, reduced-motion support, a minimum display time, a content-ready check and a maximum wait. PNG manifest icons and an iPhone 13 Apple startup image are supplied for the native launch interval before the web view paints; their behavior on a physical device remains unverified. Selected note edits and tombstones use a per-owner Dexie queue and `/api/sync/notes`, with server versions, operation receipts, a conflict UI and preserved unsent changes on sign-out. Reloading a protected route while fully offline and selected file caching remain incomplete. PDF rendering is loaded only on its reader route; ambient noise is generated on demand by Web Audio.

The design targets a mobile p75 INP of 200 ms and near-60 fps scrolling on a 60 Hz reference device. These are targets; field measurements and bundle budgets are pending.
