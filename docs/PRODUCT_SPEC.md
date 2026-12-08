# LifeOS product contract — phase 1

LifeOS is a private, multi-account personal application. The interface supports Persian (`/fa`, right to left) and English (`/en`, left to right). Both locales use the same domain services and data. A language change cannot change ownership. Default timezone is `Asia/Tehran`; users may change it in a later phase. Mobile layouts start at 320 px.

This document defines the fixed feature scope. `docs/FEATURE_MATRIX.json` reports implementation and verification separately. A schema or registry entry does not make a feature complete.

| ID | Capability | Acceptance contract |
| --- | --- | --- |
| F01 | Connections | Link two existing records belonging to the same owner, with unique relation and safe deletion. |
| F02 | Dashboard and widgets | Show owner-scoped summaries and notifications; later provide configurable widget instances and layouts. |
| F03 | Quick capture and inbox | Capture text/link/file quickly and convert to another owned record without losing provenance. |
| F04 | Global search | Search only permitted owner fields, normalize Persian/Arabic variants, paginate with a cap. |
| F05 | Automation | Execute only registered triggers, conditions and actions with depth, rate and cooldown limits. |
| F06 | Tasks and projects | Create, update and organize owned tasks/projects, support conflicts and recurrence. |
| F07 | Goals and action plans | Create a goal with an actionable task atomically; later add targets, plans and progress. |
| F08 | Calendar and today | Show today's items and timed/all-day events in the selected timezone and calendar. |
| F09 | Notifications and reminders | Create owner-scoped in-app notifications through durable jobs; later schedule reminders and push. |
| F10 | Habits and routines | Record one habit occurrence uniquely; define routines with bounded steps. |
| F11 | Focus and time | Start, pause and complete tracked focus sessions. |
| F12 | Notes and journal | Store versioned searchable notes and optional journal dates with conflict handling. |
| F13 | Dollar and gold market | Show attributed, unit-aware, timestamped quotes, never stale values without a label. |
| F14 | Trades and assets | Record trades with weighted-average cost, fees, no overselling and separate realized/unrealized results. |
| F15 | Income, expenses and budgets | Keep exact amounts by currency and distinguish transfers and asset purchases from consumption. |
| F16 | Installments and renewals | Model obligations, due occurrences and payments without double counting. |
| F17 | Weather | Show attributed observations and forecast for an owned saved location. |
| F18 | Library and PDF | Keep private books, progress, sessions and annotations; load PDF tools only on the book route. |
| F19 | Personal audio | Play owner-uploaded tracks and playlists with progress; no global music catalog. |
| F20 | Files and photos | Validate true type, size and quota; store privately and authorize every download. |
| F21 | Links and read later | Save owned bookmarks and reading state; provide normalized search. |
| F22 | Shopping and wishes | Track list items, estimates, actual costs and optional linked transactions. |
| F23 | Collection builder and API widget | Use versioned, bounded field schemas and server-only encrypted external secrets. |
| F24 | App modes | Store mode-specific layout, theme and notification policy without deleting module data. |
| F25 | Themes | Provide 10 named palettes, a constrained theme editor, preview/cancel/save/reset and device quality modes. |

## Shared requirements

- All private reads, writes, searches, exports, downloads, jobs and notifications derive `ownerId` from a verified server session or a persisted server-created job. Body, query and client headers never authorize an owner.
- Authentication uses Better Auth, verified email and password, durable rate limiting, secure HttpOnly cookies and session revocation. No account-existence disclosure. Production sign-up and recovery require a reachable mail transport.
- Records have owner, creation/update timestamps, version and schema version; selected records use tombstones. Instant timestamps use UTC in MongoDB and ISO over the API. All-day dates and recurrence are separate.
- Financial DTO amounts are decimal strings, never derived from floating point arithmetic. Rial/toman conversion is explicit. Multiple currencies are not summed without a rate and rate timestamp.
- Offline phase 1 is limited to tasks, notes, habit entries, bookmarks and selected files. Financial mutations stay online until conflict and idempotency tests exist. Per-owner queues expose local/pending/synced/conflict/failed. Current code only establishes the Dexie contract; offline mutation behavior is not complete.
- Small bounded arrays may be embedded (task checklist, routine steps, widget layout IDs). Growing histories are separate collections.
- The primary mobile navigation is Home, Today, Add, Search and Explore. Unimplemented modules appear as planned items without action links.

## Exclusions

Social networking, team workspace, direct bank connection, automatic trading, advanced OCR, mandatory AI, video editing, executable plugin marketplace and global music catalog are outside this version.
