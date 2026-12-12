# Data model and migration contract

## Runtime schemas and ownership

`src/core/models/contracts.ts` contains the baseline planned-model Zod catalog. Each catalog entry contains its required/optional fields, references, index intent and deletion policy. Later runtime collections such as `automationRateBuckets`, `weatherPreferences` and `readingSessionCorrections` use their domain service schemas and active indexes as the executable source of truth. A catalog entry alone is not evidence that a module has a working service. Better Auth's `user`, `session`, `account` and `verification` records use the installed library's MongoDB adapter schema; we do not redefine or migrate them by hand.

Private documents use MongoDB `_id`, `ownerId`, `createdAt`, `updatedAt`, positive `version`, positive `schemaVersion` and optional `deletedAt` tombstone. `version` changes with an edit and is used in optimistic concurrency; `schemaVersion` changes only when the document shape is migrated. The API exposes an `id` hex string and ISO UTC timestamps, omits `ownerId` unless required by a trusted server consumer, and passes exact amounts as decimal strings. The current goal/task DTO functions are in `src/modules/goals/repository.ts`. Public quote/weather caches do not use `ownerId` and never contain personal data.

| Group | Logical documents and important relations |
| --- | --- |
| Identity and preferences | Better Auth user/session/account/verification; `userPreferences` (locale, timezone, currency, enabled modules, theme, mode); `devices` (device quality/accessibility). |
| Connections and dashboard | `entityLinks` (both endpoint refs), `inboxItems`, `dashboardLayouts` (bounded widget IDs), `widgetInstances`. |
| Work and goals | `projects`, `tasks` (parent/project/goal/recurrence refs, stable `planSourceRef` and bounded checklist), `goals`, `goalProgress` (unique source ref). |
| Calendar and habits | `calendarEvents` (instant vs all-day), `recurrenceSeries` (calendar, local time, timezone, month-end policy), `occurrences`, `habits`, `habitEntries`, `routines` (bounded steps), `routineEntries` (local day, version and step snapshot), `focusSessions`. |
| Writing and resources | `notes` (content version and searchable text), `tags`, `bookmarks`. |
| Finance | `financialAccounts`, `financialTransactions` (kind, accounts, source and reversal refs), `budgets`. |
| Trades and commitments | `instruments`, `trades`, `tradeCorrections`, `obligations`, `paymentOccurrences`, `payments`, `paymentCorrections`. |
| Market and weather | Public `quoteCache`/`weatherCache`; private `marketWatchlists`, `priceAlerts`, `savedLocations`, `weatherPreferences` (default saved city). |
| Files and reading | `fileAssets`, `books`, `readingProgress`, `readingSessions`, `readingSessionCorrections` (audited page changes), `annotations`. |
| Audio and shopping | `audioTracks`, `playlists`, `playbackProgress`, `shoppingLists`, `shoppingItems`, `shoppingCorrections`. |
| Builder and appearance | `customCollections`, `customRecords`, `integrationConnections`, `themes`, `modes`, `modeSchedules`. |
| Execution and sync | `automationRules`, `automationEvents`, `automationRuns`, `automationRateBuckets` (temporary owner/hour quota), `outboxEvents`, `jobs`, `automationEffects`, `notifications`, `pushSubscriptions`, `mutationReceipts`, `syncChanges`, `activityHistory`. |

The baseline catalog is `src/core/models/contracts.ts`. For implemented features, the domain service's Zod schema, DTO mapper and collection type are the executable source of truth; see `src/modules/*/service.ts`, `src/core/relations/service.ts`, `src/core/jobs/worker.ts` and `src/design/preferences.ts`. All new repositories must validate references and `ownerId` before exposing routes.

Account backup/restore and purge include weather preferences and reading-session correction history. Older backups that lack these optional collections restore with empty defaults.

## Active indexes created by `db:setup`

| Collection | Index | Purpose |
| --- | --- | --- |
| `user` | unique `email` | Prevent duplicate accounts before sign-up. |
| `session` | unique `token` | Prevent duplicate auth sessions. |
| `goals` | `ownerId,updatedAt desc,_id desc`; `ownerId,titleNormalized text` | Owned listing and search. |
| `tasks` | `ownerId,status,dueAt`; `ownerId,goalId`; `ownerId,titleNormalized text`; unique partial `ownerId,goalId,dueDate` for plan steps | Today, relation and search; one applied step per goal date. |
| `userPreferences` | unique `ownerId` | One preference document per account. |
| `themes` | `ownerId,_id` | Owned custom theme lookup. |
| `outboxEvents` | unique `ownerId,eventId` | Event identity. |
| `jobs` | `status,runAt,leaseUntil`; unique `ownerId,eventId` | Atomic claim and one job per event. |
| `notifications` | unique `ownerId,eventId`; `ownerId,createdAt desc,_id desc` | One local notification per event and owned listing. |
| `mutationReceipts` | unique `ownerId,operationId` | Idempotent mutation replay. |
| `automationEffects` | unique `ownerId,eventId,ruleVersion,actionId` | Local effect receipt. |
| `automationRateBuckets` | unique `ownerId,hour`; TTL on `expiresAt` | Transactional 60-action hourly cap per owner; temporary bucket cleanup. |
| `syncChanges` | `ownerId,updatedAt,_id` | Future sync cursor. |
| `entityLinks` | unique owner/source/target/relation | Future duplicate relation prevention. |
| `habitEntries` | unique `ownerId,habitId,occurrenceDate` | Future habit occurrence uniqueness. |
| `goalProgress` | unique `ownerId,sourceRef` when sourceRef is a string | Future progress deduplication. |
| `weatherPreferences` | unique `ownerId` | One default city per owner, with Tehran fallback when deleted. |
| `readingSessions` | `ownerId,bookId,active,_id desc`; `ownerId,bookId,active,endPage desc` | Cursor history and recomputed high-water progress. |
| `readingSessionCorrections` | `ownerId,bookId,createdAt desc` | Owned correction audit. |
| `financialTransactions` | `ownerId,occurredAt desc,_id desc` | Future owned finance ledger. |

This table lists the original phase-one indexes only. `src/core/db/indexes.ts` now installs additional indexes for the implemented module collections, including recurrence uniqueness, file search, Push delivery, shopping, finance, market, automation and account purge/restore locks. Run `npm run db:setup` after code updates; it is idempotent. Unique optional fields use partial indexes. TTL is only for temporary cache cleanup, never for precise reminder delivery. Cursor pagination is implemented on global search and selected lists; some module lists still cap at 50.

## Reference and deletion rules

- Services must check both sides of any entity link. A reference is valid only when the target exists, has the same owner, and is not deleted. The goal/task vertical slice checks both before a worker effect.
- Tombstones are the default for syncable private entities. Hard deletion of parent records with financial or audit history is restricted. Cascading deletion is limited to ephemeral child records such as device settings and subscriptions, and must be owner-scoped. Cache records use TTL by expiry.
- Settings now offers password-confirmed account deletion. Better Auth deletes the identity, and a durable worker job deletes file bytes and owner-scoped domain collections. Selected note tombstones appear in the sync feed. Worker existence checks prevent new work after an account is removed.

## Numeric, time and recurrence rules

`src/core/finance/decimal.ts` parses Latin, Persian and Arabic digits and uses `decimal.js` with 34-digit precision and half-even rounding. `IRT → IRR` multiplies by exactly 10; the unit must always be explicit. MongoDB financial contracts use `Decimal128`, while future DTOs use strings. No arithmetic uses a JS float before conversion. Different currencies require an explicit exchange rate and timestamp before aggregation.

The trade ledger uses weighted-average cost with fees included in acquisition cost, rejects overselling and computes realized/unrealized values with Decimal128. A manually settled trade records the executed position first and posts each partial cash settlement as one source-linked transaction; the remaining cash amount and due event track the obligation. Trade corrections validate the full chronological position, reverse and repost recorded settlements, and retain an audit snapshot in one transaction. Concurrent settlements require the current trade version. Cash-basis consumer budgets count obligation payments when paid; loan principal and transfers do not count as consumption. Manual finance entries support atomic reversal. Shopping, trade and obligation payment corrections have source-owned reversal and replacement paths. Obligation payments store principal, interest and fee separately while posting one cash entry; loan interest and fees are consumer income/expense, and only principal reduces the occurrence balance. A bounded monthly obligation can be renewed through an explicit, versioned action that extends its end date by at most 366 days and materializes only new due dates in 180-day chunks without changing paid occurrences. Penalty-specific accounting remains open. A transaction/sourceRef connects purchases, trades and obligation payments to their accounting entry without duplicate expenses.

Instant times are UTC `Date` in MongoDB and ISO over the API. All-day dates are `YYYY-MM-DD` strings. A recurrence series stores calendar (`persian` or `gregorian`), timezone, local time, weekdays and month-end policy. Occurrences have a unique `(ownerId,seriesId,date)` index and a bounded generation window extended by the worker. A timed occurrence snapshots its timezone; series edits rebuild future scheduled dates while preserving earlier titles, completed rows and original timezone. The `Today` and calendar pages combine owned tasks and events. Task series edits reanchor the upcoming open occurrence and its rule in one transaction, preserving completed tasks; version and chronology checks reject conflicts. Calendar series editing passes a focused browser and DST integration flow; overlap, preference changes and device resume still need broader verification.

Financial period reports and budget windows use the authenticated owner's current IANA timezone. Each date range is half-open: local midnight on the start date is included, and local midnight after the end date is excluded. DST days can therefore contain 23 or 25 hours. Reports show one owned account and its native currency, include opening balance from earlier active entries, and restate historical periods after a source correction or reversal. Consumer income and expense are separate from asset trades, principal and transfers. Changing the timezone preference can restate historical daily groupings and budget views; an already emitted budget alert is not replayed for that preference change.

Mode schedules store their IANA timezone when created, local time, optional weekdays, next run, a per-occurrence operation ID and a worker lease. The shared recurrence engine calculates the next local occurrence, including DST adjustments. A worker claim and operation receipt prevent simultaneous workers or a retry after a crash from activating the same scheduled occurrence twice. Deleting a custom mode disables schedules that refer to it; account export, restore and purge include schedules.

## Offline and versioning

`src/pwa/offline-db.ts` defines a per-owner Dexie queue. Selected note updates/deletions now use `operationId`, `expectedVersion` and local/pending/conflict/failed states. `/api/sync/notes` calls the same receipt-backed note service, returns conflicts instead of overwriting text and exposes changed notes including tombstones. The client queues edits while the page is open, replays on reconnection, and preserves unsent changes on sign-out. Other entities and protected route reloads are still online-only; financial operations remain online.

## Account portability

`src/core/account/portability.ts` exports a versioned EJSON document with selected owner collections and ready file bytes. It omits auth sessions, Push subscriptions, internal jobs/receipts and known secret fields. Restore verifies format, collection allowlist, file count/checksum/MIME and an empty destination account, then maps ObjectIds, assigns the authenticated owner, writes fresh storage keys and inserts records in one MongoDB transaction. File storage is outside that transaction; caught failures clean staged bytes, while a crash during restore still needs operator review. `accountRestoreLocks` prevents two concurrent restores for one owner. Account purges are worker jobs in `src/core/account/purge.ts` and use an explicit owned-collection allowlist.
