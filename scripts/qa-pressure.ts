import "./env";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { deflateSync } from "node:zlib";
import { Decimal128, ObjectId } from "mongodb";

function crc32(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const tag = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([tag, data])));
  return Buffer.concat([length, tag, data, checksum]);
}
function thumbnail(index: number): Buffer {
  const width = 128, height = 128;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = y * (1 + width * 3) + 1 + x * 3;
      pixels[offset] = (index * 17 + x) & 255;
      pixels[offset + 1] = (index * 29 + y) & 255;
      pixels[offset + 2] = (x + y + index * 7) & 255;
    }
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(pixels)), pngChunk("IEND", Buffer.alloc(0))]);
}
function pdf300(): Buffer {
  const count = 300;
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${count} >>`];
  for (let index = 0; index < count; index++) {
    const content = `q 0.9 g 20 20 300 400 re f Q`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 480] /Contents ${4 + index * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  let raw = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((value, index) => { offsets.push(Buffer.byteLength(raw)); raw += `${index + 1} 0 obj\n${value}\nendobj\n`; });
  const xrefAt = Buffer.byteLength(raw);
  raw += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) raw += `${String(offset).padStart(10, "0")} 00000 n \n`;
  raw += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(raw);
}
async function timed<T>(label: string, action: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const value = await action();
  console.log(`${label}: ${(performance.now() - start).toFixed(1)} ms`);
  return value;
}
async function main() {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
  if (!/^mongodb:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//.test(uri))
    throw new Error("Pressure seed requires local MongoDB");
  const runId = `${Date.now()}_${process.pid}`;
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = `lifeos_pressure_${runId}_test`;
  process.env.PRIVATE_STORAGE_DIR = join(process.cwd(), ".data", "qa-runs", runId, "pressure-files");
  await mkdir(process.env.PRIVATE_STORAGE_DIR, { recursive: true });
  const [{ getDb, getMongoClient }, { ensureIndexes }, { storageAdapter }, { financeOverview },
    { listOpenTasks }, { widgetData }] = await Promise.all([
    import("../src/core/db/client"), import("../src/core/db/indexes"),
    import("../src/core/storage/adapter"), import("../src/modules/finance/service"),
    import("../src/modules/goals/repository"), import("../src/modules/dashboard/service"),
  ]);
  const db = getDb();
  await getMongoClient().connect();
  await ensureIndexes(db);
  const ownerId = `pressure-${runId}`;
  const now = new Date();
  const accountId = new ObjectId();
  console.log(`QA pressure run ${runId}: ${process.env.MONGODB_DB}, ${process.env.PRIVATE_STORAGE_DIR}`);
  try {
    await db.collection<{ _id: string; name: string; email: string; emailVerified: boolean }>("user")
      .insertOne({ _id: ownerId, name: "Pressure fixture", email: `${ownerId}@example.test`, emailVerified: true });
    await db.collection("financialAccounts").insertOne({ _id: accountId, ownerId, name: "Fixture cash", currency: "IRT",
      openingBalance: Decimal128.fromString("10000000"), createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 });
    const tasks = Array.from({ length: 2000 }, (_, index) => ({ _id: new ObjectId(), ownerId,
      goalId: null, projectId: null, parentId: null, recurrenceId: null,
      title: `Fixture task ${index + 1}`, titleNormalized: `fixture task ${index + 1}`,
      status: index % 4 === 0 ? "done" : "open", priority: index % 10 === 0 ? "high" : "normal",
      dueAt: null, dueDate: index % 3 === 0 ? "2026-12-10" : "2026-12-20", checklist: [],
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }));
    await timed("Insert 2000 tasks", () => db.collection("tasks").insertMany(tasks));
    const transactions = Array.from({ length: 5000 }, (_, index) => ({ _id: new ObjectId(), ownerId,
      kind: index % 5 === 0 ? "income" : "expense", amount: Decimal128.fromString(String(1000 + index)),
      currency: "IRT", accountId, destinationAccountId: null, category: "Pressure fixture",
      occurredAt: now, sourceRef: null, reversalRef: null,
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 }));
    await timed("Insert 5000 transactions", () => db.collection("financialTransactions").insertMany(transactions));
    const assets: { _id: ObjectId; ownerId: string; storageKey: string; filename: string; mime: string;
      size: number; checksum: string; uploadStatus: string; quotaBytes: number; tags: string[];
      searchText: string; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number }[] = [];
    const adapter = storageAdapter();
    for (let index = 0; index < 100; index++) {
      const data = thumbnail(index);
      const storageKey = crypto.randomUUID().replaceAll("-", "");
      await adapter.put(ownerId, storageKey, Readable.from(data), "image/png");
      assets.push({ _id: new ObjectId(), ownerId, storageKey, filename: `thumbnail-${index + 1}.png`, mime: "image/png",
        size: data.length, checksum: createHash("sha256").update(data).digest("hex"), uploadStatus: "ready",
        quotaBytes: data.length, tags: [], searchText: `thumbnail ${index + 1}`,
        createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 });
    }
    const pdf = pdf300();
    const pdfKey = crypto.randomUUID().replaceAll("-", "");
    await adapter.put(ownerId, pdfKey, Readable.from(pdf), "application/pdf");
    assets.push({ _id: new ObjectId(), ownerId, storageKey: pdfKey, filename: "300-pages.pdf", mime: "application/pdf",
      size: pdf.length, checksum: createHash("sha256").update(pdf).digest("hex"), uploadStatus: "ready",
      quotaBytes: pdf.length, tags: [], searchText: "300 pages pdf",
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 });
    await timed("Insert 100 thumbnails and 300-page PDF metadata", () => db.collection("fileAssets").insertMany(assets));
    await db.collection("fileQuota").insertOne({ ownerId, usedBytes: assets.reduce((sum, item) => sum + item.size, 0), updatedAt: now });
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loading = pdfjs.getDocument({ data: new Uint8Array(pdf) });
    const parsed = await loading.promise;
    if (parsed.numPages !== 300) throw new Error(`PDF_PAGE_COUNT_${parsed.numPages}`);
    await loading.destroy();
    const open = await timed("Read open task page", () => listOpenTasks(db, ownerId, 50));
    const finance = await timed("Read finance overview", () => financeOverview(ownerId));
    const today = await timed("Read today widget", () => widgetData(ownerId, "today"));
    const files = await timed("Read first file page", () => db.collection("fileAssets").find({ ownerId }).sort({ _id: -1 }).limit(30).toArray());
    console.log(JSON.stringify({ tasks: tasks.length, transactions: transactions.length, thumbnails: 100,
      pdfPages: parsed.numPages, pdfBytes: pdf.length, openPage: open.length,
      financeRows: finance.transactions.length, widgetRows: today.lines.length,
      filePage: files.length, memoryMiB: Math.round(process.memoryUsage().rss / 1024 / 1024) }));
  } finally { await getMongoClient().close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
