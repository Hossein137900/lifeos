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

For one verified local development account with a generated password, run `npm run user:create:local`. It is restricted to the loopback `lifeos_dev` database and a loopback app URL. The login URL, email and password are written to an ignored `.data/local-login/<run>/login.txt` file and are not printed. After a production build, `npm run preview:local` serves that development database at `http://127.0.0.1:7202/fa/login` until Ctrl+C; it checks that the database is local. `npm run qa:device:smoke -- <login.txt path>` checks the login and Persian dashboard in desktop Chrome.

## Checks

```powershell
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:e2e
npm run test:qa:e2e
npm run qa:pressure
npm run qa:weather:live
npm run qa:s3
```

`npm run verify` runs lint, typecheck, unit, integration and build. Integration tests start an independent real replica set. The ordinary `test:e2e` uses the configured local app and is useful for development. `test:qa:e2e` refuses a non-loopback MongoDB URI, creates a fresh `_test` database and private storage per run, chooses a free port, starts a worker and a production app, and runs desktop Chrome, emulated Pixel 7 Chrome and emulated iPhone 13 WebKit. Start the local MongoDB and `npm run mail:sink` first. The QA runner does not delete its evidence under `.data/qa-runs`; remove old QA databases and files manually only after reviewing their exact names and paths. It never uses the user's development database. The shared local mail sink receives only unique `example.test` accounts. `qa:pressure` creates a separate `_test` database and storage, inserts 2,000 tasks, 5,000 transactions, 100 generated images and a valid 300-page PDF, then times bounded reads. It is not a browser performance or field INP test.

If Chrome is not installed, install a compatible browser and adjust `playwright.config.ts`. The Playwright CDN can be unavailable in some regions; the system Chrome channel was verified here. Browser accounts are unique and are not deleted automatically. See [QA_REPORT.md](QA_REPORT.md) for the latest results and [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) for gates still open.

`qa:weather:live` makes exactly two read-only requests (Tehran weather and air quality) and refuses to run unless `OPEN_METEO_USAGE=noncommercial` is explicitly configured. Run it only when the use is genuinely noncommercial. `qa:s3` needs an S3 endpoint, region, credentials and `LIFEOS_QA_S3_BUCKET` (or the configured `S3_BUCKET`). It creates one uniquely named private QA object, checks full and byte-range reads, then deletes only that object. Use a dedicated test bucket where possible. The adapter accepts either `S3_ACCESS_KEY` / `S3_SECRET_KEY` or the common `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` names. It buffers each upload up to the application's 25 MiB per-file limit to supply a definite Content-Length for S3.

For a manual phone check on the same local network, set `LIFEOS_QA_DEVICE_HOST` to the computer's private Wi-Fi IPv4 address and run `npm run qa:device`. It creates a fresh `_test` database, private storage and verified test account, launches a worker and binds a production preview to the LAN. The temporary login is written under `.data/qa-device/<run>/login.txt`; it is never printed by the command. Open the printed URL on the phone and record the actual model, OS, browser and results in the QA report. The preview is plain HTTP and is suitable only for functional UI checks with this throwaway account. PWA offline behavior, Push, microphone permission and other secure-context checks need a trusted HTTPS origin; a LAN HTTP preview cannot close those gates. Stop the process with Ctrl+C when finished.

## Environment doctor and operations

`npm run doctor` reports MongoDB transaction support, auth secret presence, required auth indexes, SMTP reachability, storage choice, optional VAPID and worker configuration without printing secrets. A signed-in owner can inspect failed jobs at `GET /api/jobs/dead`. The worker retries with backoff and marks jobs dead after five attempts. A dead job is evidence requiring investigation; do not blindly reset production jobs.

The local database files and private uploads live under ignored `.data/`. The service worker caches only immutable build assets; it never caches authenticated HTML or API responses. Private uploads, in-app reminders and the worker are active. Browser Push becomes available when VAPID keys and a contact subject are configured, and requires a secure browser context and a user gesture. The local worker must be running for push, recurrence extension and account purges. Selected note edits queue in a per-account IndexedDB database and replay through `/api/sync/notes`; version conflicts offer a separate copy or the server version. Unsent changes are kept on this device when signing out, with a warning. A full reload while disconnected has no authenticated offline shell yet.

## Backup and restore of a self-hosted instance

Take a database dump and a matching private-storage snapshot while writes and the worker are paused, or use an atomic database/object-store snapshot. Keep the auth secret and storage credentials in a separate secret manager. The database dump alone does not include uploaded bytes. MongoDB Database Tools (`mongodump` and `mongorestore`) are required for these commands; they are not bundled with npm dependencies.

```powershell
$env:MONGODB_URI = '<replica-set URI for this instance>'
$env:MONGODB_DB = 'lifeos_dev'
mongodump --uri $env:MONGODB_URI --db $env:MONGODB_DB --archive='.data/lifeos-backup.archive' --gzip
Copy-Item -LiteralPath '.data/files' -Destination '.data/lifeos-files-backup' -Recurse
```

Restore into a **new empty database** and a separate private-storage directory first. Check the archive's namespace before choosing `--nsFrom` and `--nsTo`; the example maps `lifeos_dev` into `lifeos_restore_test`. Copy the matching private files into the new instance's `PRIVATE_STORAGE_DIR`, then run `npm run db:setup` and `npm run doctor` with the restored environment. Verify sign-in, owned file download and a financial balance before switching traffic. For S3, snapshot/version the private bucket instead of copying `.data/files`; restore the matching object keys under the same owner prefixes.

A signed-in user can download a versioned JSON backup in Settings. It contains selected personal collections, relations and ready private file bytes (base64); authentication sessions, Push subscriptions, worker receipts and connection secrets are excluded. The same screen exports selected tables as CSV. Restore accepts only the current backup version and only a destination account without domain data. It previews counts and file bytes, asks for the destination email, validates file checksums and MIME, creates fresh IDs and storage keys, and applies the database records in a transaction. The JSON body limit is 285 MiB; this path currently buffers the bundle in memory and needs a streaming archive for larger installations. Test a restore into a fresh account before relying on a backup. External integrations must be reconnected afterward. Account deletion requires the signed-in user's password and exact email confirmation; the worker then purges private files and owner-scoped records. Keep the worker running until its purge job finishes.

```powershell
mongorestore --uri $env:MONGODB_URI --archive='.data/lifeos-backup.archive' --gzip --nsFrom='lifeos_dev.*' --nsTo='lifeos_restore_test.*'
```

## Optional integrations

- Bookmark metadata fill makes a server-side HTTPS request to a public page only when the user presses the fetch button. It is rate limited per account and never follows redirects; unsupported pages can still be saved by entering a title manually. The server needs outbound HTTPS and DNS for this optional action.
- A personal theme can use one of the owner's ready PNG/JPEG files as a background. Settings lists owned images; save makes the file an owned theme reference. The authorized `/api/files/{id}/thumbnail` route renders a bounded WebP preview and sends `Cache-Control: private, no-store`. Deleting a file used by an active saved theme is rejected until the theme is deleted. Keep the private storage directory or bucket durable; the database record alone does not include image bytes.
- Set `OPEN_METEO_USAGE=noncommercial` only for eligible noncommercial use. Commercial use needs `OPEN_METEO_USAGE=commercial` and a licensed `OPEN_METEO_API_KEY`. Without an explicit setting, the weather UI reports blocked. Weather attribution and the CAMS model label are shown in the UI.
- The market view uses NerkhAra's documented public read-only feed by default. It shows the provider link, source time and fetch time with each quote and treats stale or missing rates as stale. Set `ARZHAAM_APP_KEY` only if you have a real licensed credential and want to switch to Arzhaam. Run `npm run qa:market:live` to smoke check the four public assets without writing data.
- Generate a VAPID key pair with `web-push`, store both keys and a real `VAPID_SUBJECT` contact in the deployment secret store, and keep the same keys across app and worker instances. Replacing the pair invalidates existing browser subscriptions; users must subscribe again. Browser Push uses only approved push-provider endpoints and defers delivery during quiet hours.
- `STORAGE_DRIVER=local` is suitable for a persistent single host with a private directory outside `public/`. A deployment with ephemeral disks needs `STORAGE_DRIVER=s3` and the S3 settings in `.env.example`. The S3 path still needs an end-to-end deployment smoke test.

## Production prerequisites

Use a real SMTP transport and a high-entropy auth secret; otherwise public registration and password recovery return a configuration error. Use an Atlas or equivalent replica set and run `db:setup` after every release that adds indexes. Configure durable S3-compatible private storage for any file feature. Deploy and monitor the worker as a separate always-on process or scheduler; a serverless Next.js instance alone will not process jobs. Configure a trusted client-IP header only when an ingress overwrites it and direct access is blocked. No paid account or production deployment is provisioned by this phase.
