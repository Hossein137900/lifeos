import { Db } from "mongodb";
import { getDb } from "./client";

export async function ensureIndexes(db: Db = getDb()): Promise<void> {
  // Auth's Mongo adapter also creates these. Explicit setup makes readiness
  // deterministic before a public sign-up request is accepted.
  await db.collection("user").createIndex({ email: 1 }, { unique: true, name: "user_email_uidx" });
  await db.collection("session").createIndex({ token: 1 }, { unique: true, name: "session_token_uidx" });
  await db.collection("goals").createIndexes([
    { key: { ownerId: 1, updatedAt: -1, _id: -1 }, name: "goal_owner_updated" },
    { key: { ownerId: 1, titleNormalized: "text" }, name: "goal_owner_text", weights: { titleNormalized: 4 } },
  ]);
  await db.collection("tasks").createIndexes([
    { key: { ownerId: 1, status: 1, dueAt: 1 }, name: "task_owner_status_due" },
    { key: { ownerId: 1, goalId: 1 }, name: "task_owner_goal" },
    { key: { ownerId: 1, parentId: 1, updatedAt: -1, _id: -1 }, name: "task_owner_parent_updated" },
    { key: { ownerId: 1, updatedAt: -1, _id: -1 }, name: "task_owner_updated" },
    { key: { ownerId: 1, titleNormalized: "text" }, name: "task_owner_text", weights: { titleNormalized: 4 } },
  ]);
  await db.collection("userPreferences").createIndex({ ownerId: 1 }, { unique: true, name: "preferences_owner_unique" });
  await db.collection("accountPurgeJobs").createIndex({ ownerId: 1 }, { unique: true, name: "account_purge_owner_unique" });
  await db.collection("accountRestoreLocks").createIndex({ ownerId: 1 }, { unique: true, name: "account_restore_owner_unique" });
  await db.collection("metadataFetches").createIndex({ ownerId: 1 }, { unique: true, name: "metadata_fetch_owner_unique" });
  await db.collection("dashboardLayouts").createIndex({ ownerId: 1 }, { unique: true, name: "dashboard_owner_unique" });
  await db.collection("modes").createIndex({ ownerId: 1, updatedAt: -1 }, { name: "mode_owner_updated" });
  await db.collection("modeSchedules").createIndex({ enabled: 1, nextRunAt: 1, leaseUntil: 1 },
    { name: "mode_schedule_due" });
  await db.collection("modeSchedules").createIndex({ ownerId: 1, createdAt: -1 },
    { name: "mode_schedule_owner" });
  await db.collection("books").createIndexes([
    { key: { ownerId: 1, updatedAt: -1 }, name: "book_owner_updated" },
    { key: { ownerId: 1, fileId: 1 }, unique: true, name: "book_owner_file_unique" },
  ]);
  await db.collection("annotations").createIndex({ ownerId: 1, bookId: 1, page: 1 },
    { unique: true, name: "annotation_owner_page_unique" });
  await db.collection("readingSessions").createIndex({ ownerId: 1, bookId: 1 },
    { unique: true, partialFilterExpression: { active: true }, name: "reading_one_active" });
  await db.collection("readingSessions").createIndex({ ownerId: 1, bookId: 1, active: 1, _id: -1 },
    { name: "reading_owner_book_history" });
  await db.collection("readingSessions").createIndex({ ownerId: 1, bookId: 1, active: 1, endPage: -1 },
    { name: "reading_owner_book_progress" });
  await db.collection("readingSessionCorrections").createIndex({ ownerId: 1, bookId: 1, createdAt: -1 },
    { name: "reading_correction_owner_book" });
  await db.collection("audioTracks").createIndex({ ownerId: 1, fileId: 1 }, { unique: true, name: "audio_owner_file_unique" });
  await db.collection("playlists").createIndex({ ownerId: 1, updatedAt: -1 }, { name: "playlist_owner_updated" });
  await db.collection("playbackProgress").createIndex({ ownerId: 1, trackId: 1 }, { unique: true, name: "playback_owner_track_unique" });
  await db.collection("customCollections").createIndex({ ownerId: 1, updatedAt: -1 }, { name: "collection_owner_updated" });
  await db.collection("customRecords").createIndexes([
    { key: { ownerId: 1, collectionId: 1, _id: -1 }, name: "record_owner_collection_cursor" },
    { key: { ownerId: 1, searchText: "text" }, name: "record_owner_text" },
  ]);
  await db.collection("apiWidgets").createIndex({ ownerId: 1, createdAt: -1 }, { name: "api_widget_owner_created" });
  await db.collection("automationRules").createIndex({ ownerId: 1, enabled: 1, trigger: 1 }, { name: "rule_owner_trigger" });
  await db.collection("automationEvents").createIndexes([
    { key: { ownerId: 1, trigger: 1, sourceRef: 1, sourceVersion: 1 }, unique: true, name: "automation_event_unique" },
    { key: { status: 1, dueAt: 1, leaseUntil: 1 }, name: "automation_event_claim" },
  ]);
  await db.collection("automationRuns").createIndex({ ownerId: 1, eventId: 1, ruleId: 1 },
    { unique: true, name: "automation_run_unique" });
  await db.collection("automationRateBuckets").createIndexes([
    { key: { ownerId: 1, hour: 1 }, unique: true, name: "automation_rate_owner_hour_unique" },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: "automation_rate_expiry" },
  ]);
  await db.collection("tasks").createIndex({ ownerId: 1, automationSourceRef: 1 },
    { unique: true, partialFilterExpression: { automationSourceRef: { $type: "string" } }, name: "task_automation_source_unique" });
  await db.collection("tasks").createIndex({ ownerId: 1, planSourceRef: 1 },
    { unique: true, partialFilterExpression: { planSourceRef: { $type: "string" } }, name: "task_goal_plan_source_unique" });
  await db.collection("tasks").createIndex({ ownerId: 1, goalId: 1, dueDate: 1 },
    { unique: true, partialFilterExpression: { planSourceRef: { $type: "string" }, dueDate: { $type: "string" } },
      name: "task_goal_plan_due_unique" });
  await db.collection("tasks").createIndex({ ownerId: 1, noteSourceRef: 1 },
    { unique: true, partialFilterExpression: { noteSourceRef: { $type: "string" } }, name: "task_note_source_unique" });
  await db.collection("weatherPreferences").createIndex({ ownerId: 1 },
    { unique: true, name: "weather_preference_owner_unique" });
  await db.collection("taskRecurrences").createIndex({ ownerId: 1, active: 1 }, { name: "task_recurrence_owner_active" });
  await db.collection("tasks").createIndex({ ownerId: 1, recurrenceId: 1, dueDate: 1 },
    { unique: true, partialFilterExpression: { recurrenceId: { $type: "objectId" }, dueDate: { $type: "string" } },
      name: "task_recurrence_occurrence_unique" });
  await db.collection("themes").createIndex({ ownerId: 1, _id: 1 }, { name: "theme_owner_id" });
  await db.collection("outboxEvents").createIndex({ ownerId: 1, eventId: 1 }, { unique: true, name: "event_owner_unique" });
  await db.collection("jobs").createIndexes([
    { key: { status: 1, runAt: 1, leaseUntil: 1 }, name: "job_claim" },
    { key: { ownerId: 1, eventId: 1 }, unique: true, name: "job_event_unique" },
  ]);
  await db.collection("notifications").createIndexes([
    { key: { ownerId: 1, eventId: 1 }, unique: true, name: "notification_event_unique" },
    { key: { ownerId: 1, createdAt: -1, _id: -1 }, name: "notification_owner_created" },
  ]);
  await db.collection("reminders").createIndexes([
    { key: { status: 1, dueAt: 1, leaseUntil: 1 }, name: "reminder_claim" },
    { key: { ownerId: 1, sourceRef: 1 }, unique: true, partialFilterExpression: { sourceRef: { $type: "string" } }, name: "reminder_owner_source_unique" },
    { key: { ownerId: 1, dueAt: 1 }, name: "reminder_owner_due" },
  ]);
  await db.collection("notificationPreferences").createIndex({ ownerId: 1 }, { unique: true, name: "notification_preferences_owner" });
  await db.collection("pushSubscriptions").createIndexes([
    { key: { ownerId: 1, endpoint: 1 }, unique: true, name: "push_owner_endpoint_unique" },
    { key: { endpoint: 1 }, unique: true, name: "push_endpoint_unique" },
  ]);
  await db.collection("pushDeliveries").createIndexes([
    { key: { ownerId: 1, notificationId: 1, subscriptionId: 1 }, unique: true, name: "push_delivery_unique" },
    { key: { status: 1, runAt: 1, leaseUntil: 1 }, name: "push_delivery_claim" },
  ]);
  await db.collection("mutationReceipts").createIndex({ ownerId: 1, operationId: 1 }, { unique: true, name: "receipt_owner_operation" });
  await db.collection("operationReceipts").createIndex({ ownerId: 1, operationId: 1, kind: 1 }, { unique: true, name: "operation_owner_kind_unique" });
  await db.collection("syncChanges").createIndex({ ownerId: 1, updatedAt: 1, _id: 1 }, { name: "sync_owner_updated" });
  await db.collection("entityLinks").createIndex(
    { ownerId: 1, sourceType: 1, sourceId: 1, targetType: 1, targetId: 1, relationType: 1 },
    { unique: true, name: "link_owner_relation_unique" },
  );
  await db.collection("habitEntries").createIndex(
    { ownerId: 1, habitId: 1, occurrenceDate: 1 },
    { unique: true, name: "habit_owner_occurrence_unique" },
  );
  await db.collection("habits").createIndex({ ownerId: 1, updatedAt: -1, _id: -1 }, { name: "habit_owner_updated" });
  await db.collection("habitEntries").createIndex({ ownerId: 1, occurrenceDate: -1 }, { name: "habit_entry_owner_date" });
  await db.collection("routines").createIndex({ ownerId: 1, updatedAt: -1 }, { name: "routine_owner_updated" });
  await db.collection("routineEntries").createIndex({ ownerId: 1, routineId: 1, date: 1 },
    { unique: true, name: "routine_day_unique" });
  await db.collection("focusSessions").createIndexes([
    { key: { ownerId: 1, startedAt: -1, _id: -1 }, name: "focus_owner_started" },
    { key: { ownerId: 1 }, unique: true, partialFilterExpression: { active: true }, name: "focus_one_active_per_owner" },
  ]);
  await db.collection("calendarEvents").createIndexes([
    { key: { ownerId: 1, startDate: 1 }, name: "event_owner_date" },
    { key: { ownerId: 1, startAt: 1 }, name: "event_owner_instant" },
  ]);
  await db.collection("recurrenceSeries").createIndex({ ownerId: 1, sourceId: 1 }, { name: "series_owner_source" });
  await db.collection("occurrences").createIndexes([
    { key: { ownerId: 1, seriesId: 1, date: 1 }, unique: true, name: "occurrence_owner_series_date" },
    { key: { ownerId: 1, date: 1 }, name: "occurrence_owner_date" },
  ]);
  await db.collection("goalProgress").createIndex(
    { ownerId: 1, sourceRef: 1 },
    { unique: true, partialFilterExpression: { sourceRef: { $type: "string" } }, name: "progress_owner_source_unique" },
  );
  await db.collection("projects").createIndex({ ownerId: 1, updatedAt: -1, _id: -1 }, { name: "project_owner_updated" });
  await db.collection("notes").createIndexes([
    { key: { ownerId: 1, updatedAt: -1, _id: -1 }, name: "note_owner_updated" },
    { key: { ownerId: 1, journalDate: 1 }, name: "note_owner_journal" },
    { key: { ownerId: 1, searchText: "text" }, name: "note_owner_text" },
  ]);
  await db.collection("bookmarks").createIndexes([
    { key: { ownerId: 1, updatedAt: -1, _id: -1 }, name: "bookmark_owner_updated" },
    { key: { ownerId: 1, searchText: "text" }, name: "bookmark_owner_text" },
  ]);
  await db.collection("inboxItems").createIndex({ ownerId: 1, createdAt: -1, _id: -1 }, { name: "inbox_owner_created" });
  await db.collection("automationEffects").createIndex(
    { ownerId: 1, eventId: 1, ruleVersion: 1, actionId: 1 },
    { unique: true, name: "effect_owner_action_unique" },
  );
  await db.collection("financialTransactions").createIndex({ ownerId: 1, occurredAt: -1, _id: -1 }, { name: "finance_owner_occurred" });
  await db.collection("financialTransactions").createIndex({ ownerId: 1, sourceRef: 1 },
    { unique: true, partialFilterExpression: { sourceRef: { $type: "string" } }, name: "finance_owner_source_unique" });
  await db.collection("financialAccounts").createIndex({ ownerId: 1, createdAt: 1 }, { name: "account_owner_created" });
  await db.collection("fileAssets").createIndex({ ownerId: 1, createdAt: -1, _id: -1 }, { name: "file_owner_created" });
  await db.collection("fileAssets").createIndex({ ownerId: 1, searchText: "text" }, { name: "file_owner_text" });
  await db.collection("fileQuota").createIndex({ ownerId: 1 }, { unique: true, name: "file_quota_owner_unique" });
  await db.collection("savedLocations").createIndex({ ownerId: 1, order: 1 }, { name: "weather_owner_order" });
  await db.collection("weatherCache").createIndexes([
    { key: { provider: 1, geohash: 1, units: 1 }, unique: true, name: "weather_public_key" },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: "weather_public_ttl" },
  ]);
  await db.collection("shoppingLists").createIndex({ ownerId: 1, updatedAt: -1 }, { name: "shopping_list_owner_updated" });
  await db.collection("shoppingItems").createIndex({ ownerId: 1, listId: 1, status: 1 }, { name: "shopping_item_owner_list" });
  await db.collection("shoppingItems").createIndex({ ownerId: 1, receiptFileId: 1 },
    { partialFilterExpression: { receiptFileId: { $type: "objectId" } }, name: "shopping_item_owner_receipt" });
  await db.collection("shoppingCorrections").createIndex({ ownerId: 1, itemId: 1, createdAt: -1 },
    { name: "shopping_correction_owner_item" });
  await db.collection("shoppingCorrections").createIndex({ ownerId: 1, priorReceiptFileId: 1 },
    { partialFilterExpression: { priorReceiptFileId: { $type: "objectId" } }, name: "shopping_correction_owner_receipt" });
  await db.collection("instruments").createIndex({ ownerId: 1, symbol: 1 }, { unique: true, name: "instrument_owner_symbol_unique" });
  await db.collection("trades").createIndex({ ownerId: 1, instrumentId: 1, occurredAt: 1, _id: 1 }, { name: "trade_owner_instrument_time" });
  await db.collection("trades").createIndex({ ownerId: 1, receiptFileId: 1 },
    { partialFilterExpression: { receiptFileId: { $type: "objectId" } }, name: "trade_owner_receipt" });
  await db.collection("tradeCorrections").createIndex({ ownerId: 1, tradeId: 1, createdAt: -1 },
    { name: "trade_correction_owner_trade" });
  await db.collection("tradeCorrections").createIndex({ ownerId: 1, "before.receiptFileId": 1 },
    { partialFilterExpression: { "before.receiptFileId": { $type: "objectId" } },
      name: "trade_correction_owner_receipt" });
  await db.collection("obligations").createIndex({ status: 1, materializedThrough: 1 }, { name: "obligation_extend_due" });
  await db.collection("paymentOccurrences").createIndexes([
    { key: { ownerId: 1, obligationId: 1, dueDate: 1 }, unique: true, name: "payment_occurrence_unique" },
    { key: { ownerId: 1, status: 1, dueDate: 1 }, name: "payment_occurrence_due" },
  ]);
  await db.collection("payments").createIndex({ ownerId: 1, transactionId: 1 }, { unique: true, name: "payment_tx_unique" });
  await db.collection("paymentCorrections").createIndex({ ownerId: 1, paymentId: 1, createdAt: -1 },
    { name: "payment_correction_owner_payment" });
  await db.collection("quoteCache").createIndexes([
    { key: { provider: 1, symbol: 1, unit: 1 }, unique: true, name: "quote_public_key" },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: "quote_public_ttl" },
  ]);
  await db.collection("quoteHistory").createIndex({ provider: 1, symbol: 1, sourceTimestamp: -1 },
    { unique: true, name: "quote_history_unique" });
  await db.collection("marketWatchlists").createIndex({ ownerId: 1 }, { unique: true, name: "market_watch_owner_unique" });
  await db.collection("priceAlerts").createIndex({ ownerId: 1, active: 1, symbol: 1 }, { name: "market_alert_owner" });
  await db.collection("budgets").createIndex({ ownerId: 1, periodStart: 1, category: 1 }, { name: "budget_owner_period" });
}

export async function authIndexesReady(db: Db = getDb()): Promise<boolean> {
  try {
    const [users, sessions] = await Promise.all([
      db.collection("user").listIndexes().toArray(), db.collection("session").listIndexes().toArray(),
    ]);
    return users.some((index) => index.unique === true && index.key.email === 1)
      && sessions.some((index) => index.unique === true && index.key.token === 1);
  } catch {
    return false;
  }
}
