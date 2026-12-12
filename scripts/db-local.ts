import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";

async function main() {
  const dbPath = resolve(process.cwd(), process.env.LIFEOS_LOCAL_MONGO_DIR || ".data/mongodb");
  await mkdir(dbPath, { recursive: true });
  const replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ port: 27017, dbPath, launchTimeout: 60000 }],
    replSet: { count: 1, name: "rs0", storageEngine: "wiredTiger" },
  });
  console.log(`Local MongoDB replica set ready at ${replica.getUri()}`);
  const stop = async () => { await replica.stop(); process.exit(0); };
  process.once("SIGINT", () => { void stop(); });
  process.once("SIGTERM", () => { void stop(); });
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Local MongoDB failed"); process.exitCode = 1; });
