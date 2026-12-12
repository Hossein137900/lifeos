import "./env";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { processOneJob } from "../src/core/jobs/worker";
import { processOneReminder } from "../src/modules/notifications/service";
import { cleanupOneDeletedFile } from "../src/modules/files/service";
import { extendOneObligation } from "../src/modules/obligations/service";
import { processOneAutomationEvent } from "../src/modules/automations/service";
import { queueOnePushNotification, processOnePushDelivery } from "../src/modules/notifications/push";
import { extendOneCalendarSeries } from "../src/modules/calendar/service";
import { processOneAccountPurge } from "../src/core/account/purge";
import { processOneModeSchedule } from "../src/modules/modes/service";

let stopping = false;
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });

async function main() {
  await connectDb();
  console.log("LifeOS worker started");
  while (!stopping) {
    try {
      const processed = await processOneJob() || await processOneReminder() || await cleanupOneDeletedFile()
        || await extendOneObligation() || await processOneAutomationEvent()
        || await queueOnePushNotification() || await processOnePushDelivery() || await extendOneCalendarSeries()
        || await processOneModeSchedule() || await processOneAccountPurge();
      if (!processed) await new Promise((resolve) => setTimeout(resolve, 750));
    } catch { await new Promise((resolve) => setTimeout(resolve, 1500)); }
  }
  await getMongoClient().close();
  console.log("LifeOS worker stopped");
}

main().catch(() => { console.error("Worker startup failed"); process.exitCode = 1; });
