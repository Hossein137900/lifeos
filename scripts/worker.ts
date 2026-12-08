import "./env";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { processOneJob } from "../src/core/jobs/worker";

let stopping = false;
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });

async function main() {
  await connectDb();
  console.log("LifeOS worker started");
  while (!stopping) {
    try {
      const processed = await processOneJob();
      if (!processed) await new Promise((resolve) => setTimeout(resolve, 750));
    } catch { await new Promise((resolve) => setTimeout(resolve, 1500)); }
  }
  await getMongoClient().close();
  console.log("LifeOS worker stopped");
}

main().catch(() => { console.error("Worker startup failed"); process.exitCode = 1; });
