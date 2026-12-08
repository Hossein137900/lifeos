# Data model and migration contract

## Runtime schemas and ownership

`src/core/models/contracts.ts` contains executable Zod schemas for every planned logical model listed below. Each catalog entry contains its required/optional fields, references, index intent and deletion policy. This is a persistence contract, not evidence that a module has a working service. Better Auth's `user`, `session`, `account` and `verification` records use the installed library's MongoDB adapter schema; we do not redefine or migrate them by hand.

Private documents use MongoDB `_id`, `ownerId`, `createdAt`, `updatedAt`, positive `version`, positive `schemaVersion` and optional `deletedAt` tombstone. `version` changes with an edit and is used in optimistic concurrency; `schemaVersion` changes only when the document shape is migrated. The API exposes an `id` hex string and ISO UTC timestamps, omits `ownerId` unless required by a trusted server consumer, and passes exact amounts as decimal strings. The current goal/task DTO functions are in `src/modules/goals/repository.ts`. Public quote/weather caches do not use `ownerId` and never contain personal data.

| Group | Logical documents and important relations |
| --- | --- |
| Identity and preferences | Better Auth user/session/account/verification; `userPreferences` (locale, timezone, currency, enabled modules, theme, mode); `devices` (device quality/accessibility). |
| Connections and dashboard | `entityLinks` (both endpoint refs), `inboxItems`, `dashboardLayouts` (bounded widget IDs), `widgetInstances`. |
| Work and goals | `projects`, `tasks` (parent/project/goal/recurrence refs and bounded checklist), `goals`, `goalProgress` (unique source ref). |
| Calendar and habits | `calendarEvents` (instant vs all-day), `recurrenceSeries` (calendar, local time, timezone, month-end policy), `occurrences`, `habits`, `habitEntries`, `routines` (bounded steps), `focusSessions`. |
| Writing and resources | `notes` (content version and searchable text), `tags`, `bookmarks`. |
| Finance | `financialAccounts`, `financialTransactions` (kind, accounts, source and reversal refs), `budgets`. |
| Trades and commitments | `instruments`, `trades`, `obligations`, `paymentOccurrences`, `payments`. |
| Market and weather | Public `quoteCache`/`weatherCache`; private `marketWatchlists`, `priceAlerts`, `savedLocations`. |
| Files and reading | `fileAssets`, `books`, `readingProgress`, `readingSessions`, `annotations`. |
| Audio and shopping | `audioTracks`, `playlists`, `playbackProgress`, `shoppingLists`, `shoppingItems`. |
| Builder and appearance | `customCollections`, `customRecords`, `integrationConnections`, `themes`, `modes`. |
| Execution and sync | `automationRules`, `outboxEvents`, `jobs`, `automationRuns`, `automationEffects`, `notifications`, `pushSubscriptions`, `mutationReceipts`, `syncChanges`, `activityHistory`. |

The source of truth for exact Zod field types is `src/core/models/contracts.ts`. The current persistence implementations are `src/modules/goals/{schema,repository,service}.ts`, `src/core/events/types.ts`, `src/core/jobs/worker.ts` and `src/design/preferences.ts`. Future repositories must parse against catalog schemas, check every reference's existence and `ownerId`, and provide safe DTO mappers before exposing new routes.

## Active indexes created by `db:setup`

| Collection | Index | Purpose |
| --- | --- | --- |
| `user` | unique `email` | Prevent duplicate accounts before sign-up. |
| `session` | unique `token` | Prevent duplicate auth sessions. |
| `goals` | `ownerId,updatedAt desc,_id desc`; `ownerId,titleNormalized text` | Owned listing and search. |
| `tasks` | `ownerId,status,dueAt`; `ownerId,goalId`; `ownerId,titleNormalized text` | Today, relation and search. |
| `userPreferences` | unique `ownerId` | One preference document per account. |
| `themes` | `ownerId,_id` | Owned custom theme lookup. |
| `outboxEvents` | unique `ownerId,eventId` | Event identity. |
| `jobs` | `status,runAt,leaseUntil`; unique `ownerId,eventId` | Atomic claim and one job per event. |
| `notifications` | unique `ownerId,eventId`; `ownerId,createdAt desc,_id desc` | One local notification per event and owned listing. |
| `mutationReceipts` | unique `ownerId,operationId` | Idempotent mutation replay. |
| `automationEffects` | unique `ownerId,eventId,ruleVersion,actionId` | Local effect receipt. |
| `syncChanges` | `ownerId,updatedAt,_id` | Future sync cursor. |
| `entityLinks` | unique owner/source/target/relation | Future duplicate relation prevention. |
| `habitEntries` | unique `ownerId,habitId,occurrenceDate` | Future habit occurrence uniqueness. |
| `goalProgress` | unique `ownerId,sourceRef` when sourceRef is a string | Future progress deduplication. |
| `financialTransactions` | `ownerId,occurredAt desc,_id desc` | Future owned finance ledger. |

Catalog index strings beyond this table are **planned**, not installed. Before implementing those modules, add real `createIndex` operations, query tests and an idempotent migration to `src/core/db/indexes.ts`. Unique optional fields use partial indexes. TTL is only for temporary cache cleanup, never for precise reminder delivery. List endpoints cap at 50 records; phase two must add stable `(sort field,_id)` cursors for larger result sets.

## Reference and deletion rules

- Services must check both sides of any entity link. A reference is valid only when the target exists, has the same owner, and is not deleted. The goal/task vertical slice checks both before a worker effect.
- Tombstones are the default for syncable private entities. Hard deletion of parent records with financial or audit history is restricted. Cascading deletion is limited to ephemeral child records such as device settings and subscriptions, and must be owner-scoped. Cache records use TTL by expiry.
- The current code has no user-facing delete operation. Full account deletion, orphan cleanup and tombstone sync are phase-two work. Worker existence checks prevent new work after an account is removed.

## Numeric, time and recurrence rules

`src/core/finance/decimal.ts` parses Latin, Persian and Arabic digits and uses `decimal.js` with 34-digit precision and half-even rounding. `IRT → IRR` multiplies by exactly 10; the unit must always be explicit. MongoDB financial contracts use `Decimal128`, while future DTOs use strings. No arithmetic uses a JS float before conversion. Different currencies require an explicit exchange rate and timestamp before aggregation.

The future trade ledger uses weighted-average cost with fees included in acquisition cost. It must reject overselling, separate realized/unrealized gains and rebuild or reverse positions when old trades change. Cash-basis consumer budgets count an installment purchase on payment; loan principal and transfers do not count as consumption. Interest, fee and penalty are separate. A transaction/sourceRef must connect a trade, payment and its accounting entry without duplicate expenses. These are **requirements**, not implemented finance behavior.

Instant times are UTC `Date` in MongoDB and ISO over the API. All-day dates are `YYYY-MM-DD` strings. A recurrence series stores calendar (`persian` or `gregorian`), timezone, local time, weekdays and month-end policy. An occurrence needs a unique `(ownerId,seriesId,date)` index and a bounded generation window. Editing or deleting a series must update future reminders. The present `Today` page lists open tasks; a full calendar/recurrence engine is pending.

## Offline and versioning

`src/pwa/offline-db.ts` defines a per-owner Dexie queue with `operationId`, `expectedVersion` and local/pending/synced/conflict/failed states for task, note, habit entry and bookmark mutations. Only the schema exists today. A future sync endpoint must persist receipts atomically with domain changes, return conflicts instead of silently overwriting text, synchronize tombstones, and reject late results from a previous account. Financial operations remain online until those guarantees are tested.
