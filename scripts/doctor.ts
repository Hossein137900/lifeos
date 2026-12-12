import "./env";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { authIndexesReady } from "../src/core/db/indexes";
import { verifyEmailTransport } from "../src/integrations/email/smtp";

async function main() {
  const results: Record<string, string> = {};
  results.auth = process.env.BETTER_AUTH_SECRET && process.env.BETTER_AUTH_SECRET.length >= 32 && !process.env.BETTER_AUTH_SECRET.startsWith("replace-") ? "ready" : "missing usable secret (min 32 chars)";
  results.baseUrl = process.env.BETTER_AUTH_URL ? "configured" : "using local default";
  try {
    const db = await connectDb();
    const hello = await db.admin().command({ hello: 1 });
    results.mongo = hello.setName || hello.msg === "isdbgrid" ? "transaction capable" : "standalone: transactions unavailable";
    results.authIndexes = await authIndexesReady(db) ? "ready" : "run db:setup";
  } catch { results.mongo = "unavailable"; results.authIndexes = "unavailable"; }
  results.mail = await verifyEmailTransport() ? "reachable" : "unavailable";
  results.storage = process.env.STORAGE_DRIVER === "s3"
    ? process.env.S3_ENDPOINT && process.env.S3_BUCKET &&
      (process.env.S3_ACCESS_KEY || process.env.S3_ACCESS_KEY_ID) &&
      (process.env.S3_SECRET_KEY || process.env.S3_SECRET_ACCESS_KEY) ? "S3 configured" : "S3 incomplete"
    : process.env.NODE_ENV === "production" ? "local storage is not durable for serverless" : "local private storage";
  results.vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? "configured" : "optional: not configured";
  results.worker = process.env.WORKER_EXTERNAL === "true" ? "external worker declared; verify deployment" : "run worker:dev separately";
  for (const [name, status] of Object.entries(results)) console.log(`${name}: ${status}`);
  if (results.mongo !== "transaction capable" || results.authIndexes !== "ready" || results.auth !== "ready") process.exitCode = 1;
}

main().catch(() => { console.error("Doctor failed"); process.exitCode = 1; })
  .finally(async () => { await getMongoClient().close(); });
