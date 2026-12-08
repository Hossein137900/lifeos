import "./env";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { ensureIndexes, authIndexesReady } from "../src/core/db/indexes";

async function main() {
  const db = await connectDb();
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid") throw new Error("MongoDB replica set or sharded cluster is required");
  await ensureIndexes(db);
  if (!await authIndexesReady(db)) throw new Error("Unique auth email index is not ready");
  console.log("Database indexes ready; transaction-capable MongoDB detected.");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : "Database setup failed"); process.exitCode = 1; })
  .finally(async () => { await getMongoClient().close(); });
