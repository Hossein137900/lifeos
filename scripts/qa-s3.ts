import "./env";
import { Readable } from "node:stream";
import { storageAdapter } from "../src/core/storage/adapter";

async function bytes(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function main() {
  const bucket = process.env.LIFEOS_QA_S3_BUCKET?.trim() || process.env.S3_BUCKET?.trim();
  if (!bucket || !process.env.S3_ENDPOINT || !(process.env.S3_ACCESS_KEY || process.env.S3_ACCESS_KEY_ID) ||
      !(process.env.S3_SECRET_KEY || process.env.S3_SECRET_ACCESS_KEY))
    throw new Error("QA_S3_CONFIGURATION_MISSING");
  process.env.STORAGE_DRIVER = "s3";
  process.env.S3_BUCKET = bucket;
  const storage = storageAdapter();
  const ownerId = `lifeosqa${Date.now()}`;
  const key = `probe${crypto.randomUUID().replaceAll("-", "")}`;
  const body = Buffer.from(`LifeOS private storage QA ${ownerId}`, "utf8");
  let uploaded = false;
  try {
    await storage.put(ownerId, key, Readable.from([body]), "text/plain");
    uploaded = true;
    const full = await bytes(await storage.get(ownerId, key));
    if (!full.equals(body)) throw new Error("S3_FULL_READ_MISMATCH");
    const range = await bytes(await storage.get(ownerId, key, { start: 0, end: 5 }));
    if (!range.equals(body.subarray(0, 6))) throw new Error("S3_RANGE_READ_MISMATCH");
    console.log("S3 QA: isolated object upload and full/range reads passed");
  } finally {
    if (uploaded) {
      await storage.delete(ownerId, key);
      console.log("S3 QA: isolated object deleted");
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "S3_QA_FAILED");
  process.exitCode = 1;
});
