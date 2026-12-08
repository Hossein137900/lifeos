import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { themeIds, themeTokenSchema } from "@/src/design/themes";

// Persistence contracts for phase-two modules. These schemas are executable,
// but a catalog entry does not imply that its service or UI is implemented.
const oid = z.instanceof(ObjectId);
const optOid = oid.nullable();
const money = z.instanceof(Decimal128);
const url = z.url();
const short = z.string().trim().min(1).max(200);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const arbitrary = z.record(z.string(), z.unknown());
const ref = z.object({ type: short, id: oid });
const privateBase = z.object({
  _id: oid, ownerId: z.string().min(1), createdAt: z.date(), updatedAt: z.date(),
  version: z.int().positive(), schemaVersion: z.int().positive(), deletedAt: z.date().optional(),
});
const publicBase = z.object({ _id: oid, createdAt: z.date(), updatedAt: z.date(), schemaVersion: z.int().positive() });
type Deletion = "tombstone" | "cascade" | "restrict" | "ttl";
function model<T extends z.ZodRawShape>(fields: T, references: string[], indexes: string[], deletion: Deletion = "tombstone") {
  return { schema: privateBase.extend(fields), references, indexes, deletion };
}
function cache<T extends z.ZodRawShape>(fields: T, indexes: string[]) {
  return { schema: publicBase.extend(fields), references: [], indexes, deletion: "ttl" as const };
}

export const modelCatalog = {
  userPreferences: model({ locale: z.enum(["fa", "en"]), timezone: short, currencyDisplay: z.enum(["IRR", "IRT"]), enabledModules: z.array(short).max(25), activeThemeId: short, activeModeId: short }, ["themes", "modes"], ["unique(ownerId)"] , "restrict"),
  devices: model({ deviceId: short, quality: z.enum(["lite", "balanced", "full"]), reducedMotion: z.boolean(), reducedTransparency: z.boolean() }, [], ["unique(ownerId,deviceId)"], "cascade"),
  entityLinks: model({ sourceType: short, sourceId: oid, targetType: short, targetId: oid, relationType: short }, ["source", "target"], ["unique(ownerId,sourceType,sourceId,targetType,targetId,relationType)"], "cascade"),
  inboxItems: model({ kind: z.enum(["text", "link", "file"]), content: short, attachmentId: optOid, convertedTo: ref.nullable() }, ["fileAssets", "convertedTo"], ["ownerId,createdAt,_id"]),
  dashboardLayouts: model({ name: short, modeId: optOid, widgetIds: z.array(oid).max(100) }, ["modes", "widgetInstances"], ["ownerId,updatedAt,_id"]),
  widgetInstances: model({ layoutId: oid, kind: short, config: arbitrary, width: z.int().min(1).max(12), height: z.int().min(1).max(12), order: z.int().nonnegative() }, ["dashboardLayouts"], ["ownerId,layoutId,order"]),
  projects: model({ title: short, status: z.enum(["active", "paused", "done"]), goalId: optOid }, ["goals"], ["ownerId,status,updatedAt,_id"]),
  tasks: model({ title: short, titleNormalized: z.string(), status: z.enum(["open", "done"]), priority: z.enum(["normal", "high"]), dueAt: z.date().nullable(), dueDate: dateOnly.nullable(), parentId: optOid, projectId: optOid, goalId: optOid, recurrenceId: optOid, checklist: z.array(z.object({ id: z.uuid(), title: short, done: z.boolean() })).max(100) }, ["tasks", "projects", "goals", "recurrenceSeries"], ["ownerId,status,dueAt", "ownerId,updatedAt,_id"]),
  goals: model({ title: short, titleNormalized: z.string(), description: z.string().max(1000), unit: z.string().nullable(), target: z.string().nullable(), plan: z.string().max(4000) }, [], ["ownerId,updatedAt,_id"]),
  goalProgress: model({ goalId: oid, delta: money, sourceRef: short.nullable(), occurredAt: z.date() }, ["goals"], ["ownerId,goalId,occurredAt", "unique(ownerId,sourceRef) partial"]),
  calendarEvents: model({ title: short, allDay: z.boolean(), startAt: z.date().nullable(), endAt: z.date().nullable(), startDate: dateOnly.nullable(), endDate: dateOnly.nullable(), timezone: short, location: z.string().nullable(), recurrenceId: optOid }, ["recurrenceSeries"], ["ownerId,startAt", "ownerId,startDate"]),
  recurrenceSeries: model({ calendar: z.enum(["gregorian", "persian"]), frequency: z.enum(["daily", "weekly", "monthly", "yearly"]), timezone: short, localTime: z.string(), weekdays: z.array(z.int().min(0).max(6)).max(7), monthEndPolicy: z.enum(["skip", "last-day"]), untilDate: dateOnly.nullable() }, [], ["ownerId,updatedAt,_id"]),
  occurrences: model({ seriesId: oid, date: dateOnly, startAt: z.date().nullable(), status: z.enum(["scheduled", "done", "cancelled"]) }, ["recurrenceSeries"], ["unique(ownerId,seriesId,date)", "ownerId,startAt"]),
  habits: model({ title: short, targetCount: z.int().positive(), unit: short, recurrenceId: optOid }, ["recurrenceSeries"], ["ownerId,updatedAt,_id"]),
  habitEntries: model({ habitId: oid, occurrenceDate: dateOnly, count: z.int().nonnegative() }, ["habits"], ["unique(ownerId,habitId,occurrenceDate)"] ),
  routines: model({ title: short, steps: z.array(z.object({ id: z.uuid(), title: short, minutes: z.int().nonnegative() })).max(50) }, [], ["ownerId,updatedAt,_id"]),
  focusSessions: model({ taskId: optOid, startedAt: z.date(), pausedSeconds: z.int().nonnegative(), endedAt: z.date().nullable() }, ["tasks"], ["ownerId,startedAt,_id"]),
  notes: model({ title: short, body: z.string().max(200000), searchText: z.string(), journalDate: dateOnly.nullable(), contentVersion: z.int().positive() }, [], ["ownerId,updatedAt,_id", "ownerId,searchText text"]),
  tags: model({ name: short, normalizedName: short }, [], ["unique(ownerId,normalizedName)"]),
  bookmarks: model({ url, title: short, description: z.string().max(2000), readStatus: z.enum(["unread", "reading", "read"]) }, [], ["ownerId,readStatus,updatedAt,_id"]),
  financialAccounts: model({ name: short, currency: z.string().length(3), openingBalance: money }, [], ["ownerId,updatedAt,_id"], "restrict"),
  financialTransactions: model({ kind: z.enum(["income", "expense", "transfer", "asset-purchase", "loan-principal", "reversal"]), amount: money, currency: z.string().length(3), accountId: oid, destinationAccountId: optOid, category: short, occurredAt: z.date(), sourceRef: short.nullable(), reversalRef: optOid }, ["financialAccounts", "financialTransactions"], ["ownerId,occurredAt,_id", "unique(ownerId,sourceRef) partial"], "restrict"),
  budgets: model({ category: short, periodStart: dateOnly, periodEnd: dateOnly, currency: z.string().length(3), limit: money }, [], ["ownerId,periodStart,category"], "restrict"),
  instruments: model({ symbol: short, name: short, unit: short, precision: z.int().min(0).max(18) }, [], ["ownerId,symbol"], "restrict"),
  trades: model({ instrumentId: oid, side: z.enum(["buy", "sell"]), quantity: money, executedPrice: money, referencePrice: money.nullable(), fee: money, counterparty: z.string().nullable(), occurredAt: z.date(), settlementAt: z.date().nullable(), transactionId: optOid }, ["instruments", "financialTransactions"], ["ownerId,instrumentId,occurredAt,_id"], "restrict"),
  obligations: model({ kind: z.enum(["installment-purchase", "loan-borrowed", "loan-lent", "bill", "subscription"]), title: short, currency: z.string().length(3), principal: money, scheduleId: optOid }, ["recurrenceSeries"], ["ownerId,updatedAt,_id"], "restrict"),
  paymentOccurrences: model({ obligationId: oid, dueDate: dateOnly, amount: money, status: z.enum(["due", "paid", "cancelled"]) }, ["obligations"], ["unique(ownerId,obligationId,dueDate)", "ownerId,status,dueDate"], "restrict"),
  payments: model({ occurrenceId: oid, amount: money, paidAt: z.date(), transactionId: oid, fee: money, interest: money }, ["paymentOccurrences", "financialTransactions"], ["unique(ownerId,transactionId)"], "restrict"),
  quoteCache: cache({ provider: short, symbol: short, unit: short, value: money, sourceTimestamp: z.date(), fetchedAt: z.date(), expiresAt: z.date() }, ["unique(provider,symbol,unit)", "ttl(expiresAt)"]),
  weatherCache: cache({ provider: short, geohash: short, units: short, payload: arbitrary, sourceTimestamp: z.date(), fetchedAt: z.date(), expiresAt: z.date() }, ["unique(provider,geohash,units)", "ttl(expiresAt)"]),
  marketWatchlists: model({ name: short, symbols: z.array(short).max(100) }, [], ["ownerId,updatedAt,_id"]),
  priceAlerts: model({ symbol: short, direction: z.enum(["above", "below"]), threshold: money, currency: short, active: z.boolean() }, [], ["ownerId,active,symbol"]),
  savedLocations: model({ name: short, latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), timezone: short }, [], ["ownerId,updatedAt,_id"]),
  fileAssets: model({ storageKey: short, mime: short, size: z.int().nonnegative(), checksum: short, uploadStatus: z.enum(["pending", "ready", "failed"]), quotaBytes: z.int().nonnegative() }, [], ["unique(ownerId,storageKey)", "ownerId,uploadStatus,updatedAt"], "restrict"),
  books: model({ fileId: oid, title: short, author: z.string().nullable() }, ["fileAssets"], ["ownerId,updatedAt,_id"]),
  readingProgress: model({ bookId: oid, page: z.int().nonnegative(), percent: z.number().min(0).max(100) }, ["books"], ["unique(ownerId,bookId)"] ),
  readingSessions: model({ bookId: oid, startedAt: z.date(), endedAt: z.date().nullable(), startPage: z.int().nonnegative(), endPage: z.int().nonnegative() }, ["books"], ["ownerId,bookId,startedAt"]),
  annotations: model({ bookId: oid, page: z.int().nonnegative(), kind: z.enum(["highlight", "note"]), content: z.string().max(10000), sourceRef: short.nullable() }, ["books"], ["ownerId,bookId,page"]),
  audioTracks: model({ fileId: oid, title: short, durationSeconds: z.number().nonnegative() }, ["fileAssets"], ["ownerId,updatedAt,_id"]),
  playlists: model({ title: short, trackIds: z.array(oid).max(1000) }, ["audioTracks"], ["ownerId,updatedAt,_id"]),
  playbackProgress: model({ trackId: oid, seconds: z.number().nonnegative() }, ["audioTracks"], ["unique(ownerId,trackId)"] ),
  shoppingLists: model({ title: short, status: z.enum(["active", "archived"]) }, [], ["ownerId,status,updatedAt,_id"]),
  shoppingItems: model({ listId: oid, title: short, quantity: money, unit: short, estimate: money.nullable(), actual: money.nullable(), status: z.enum(["needed", "bought"]), transactionId: optOid }, ["shoppingLists", "financialTransactions"], ["ownerId,listId,status"], "restrict"),
  customCollections: model({ name: short, fieldSchema: arbitrary, fieldSchemaVersion: z.int().positive() }, [], ["ownerId,updatedAt,_id"], "restrict"),
  customRecords: model({ collectionId: oid, values: arbitrary, fieldSchemaVersion: z.int().positive() }, ["customCollections"], ["ownerId,collectionId,updatedAt,_id"]),
  integrationConnections: model({ name: short, endpoint: url, secretRef: short, enabled: z.boolean() }, [], ["ownerId,updatedAt,_id"], "restrict"),
  themes: model({ name: short, baseThemeId: z.enum(themeIds), tokens: themeTokenSchema }, [], ["ownerId,updatedAt,_id"]),
  modes: model({ name: short, layoutId: optOid, themeId: short, notificationPolicy: z.enum(["all", "quiet", "none"]) }, ["dashboardLayouts", "themes"], ["ownerId,updatedAt,_id"]),
  automationRules: model({ trigger: short, conditions: z.array(arbitrary).max(20), actions: z.array(arbitrary).max(20), enabled: z.boolean(), ruleVersion: z.int().positive(), cooldownSeconds: z.int().nonnegative() }, [], ["ownerId,enabled,updatedAt,_id"]),
  outboxEvents: model({ eventId: z.uuid(), type: short, entityRef: ref, entityVersion: z.int().positive(), occurredAt: z.date(), correlationId: z.uuid(), causationId: z.uuid().nullable(), payload: arbitrary }, ["entityRef"], ["unique(ownerId,eventId)"] , "restrict"),
  jobs: model({ eventId: z.uuid(), status: z.enum(["queued", "leased", "retry", "done", "dead"]), runAt: z.date(), leaseUntil: z.date().nullable(), attempts: z.int().nonnegative(), maxAttempts: z.int().positive(), lastErrorCode: z.string().nullable() }, ["outboxEvents"], ["status,runAt,leaseUntil", "unique(ownerId,eventId)"], "restrict"),
  automationRuns: model({ ruleId: oid, eventId: z.uuid(), status: z.enum(["running", "done", "failed"]), depth: z.int().min(0).max(8) }, ["automationRules", "outboxEvents"], ["ownerId,ruleId,createdAt"] , "restrict"),
  automationEffects: model({ eventId: z.uuid(), ruleVersion: z.int().positive(), actionId: short, receipt: short }, ["outboxEvents"], ["unique(ownerId,eventId,ruleVersion,actionId)"], "restrict"),
  notifications: model({ eventId: z.uuid(), kind: short, goalId: oid.optional(), title: short, message: z.string().max(2000), readAt: z.date().nullable() }, ["outboxEvents", "goals"], ["unique(ownerId,eventId)", "ownerId,createdAt,_id"]),
  pushSubscriptions: model({ endpoint: url, p256dh: short, auth: short, deviceId: short }, ["devices"], ["unique(ownerId,endpoint)"], "cascade"),
  mutationReceipts: model({ operationId: z.uuid(), goalId: oid, taskId: oid }, ["goals", "tasks"], ["unique(ownerId,operationId)"], "restrict"),
  syncChanges: model({ entityRef: ref, changeType: z.enum(["upsert", "delete"]), entityVersion: z.int().positive() }, ["entityRef"], ["ownerId,updatedAt,_id"] , "restrict"),
  activityHistory: model({ action: short, entityRef: ref.nullable(), summary: z.string().max(500) }, ["entityRef"], ["ownerId,createdAt,_id"] , "restrict"),
} as const;

export type ModelName = keyof typeof modelCatalog;
