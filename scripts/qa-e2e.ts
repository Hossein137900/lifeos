import "./env";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

function localMongo(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const hosts = parsed.host.split(",").map((host) => host.split(":")[0].replace(/^\[|\]$/g, ""));
    return parsed.protocol === "mongodb:" && hosts.every((host) => ["127.0.0.1", "localhost", "::1"].includes(host));
  } catch { return false; }
}

async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not choose an E2E port");
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

function waitForWorker(worker: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("QA worker did not become ready")), 15000);
    const onData = (chunk: Buffer) => {
      const line = chunk.toString();
      process.stdout.write(`[qa-worker] ${line}`);
      if (line.includes("LifeOS worker started")) {
        clearTimeout(timeout);
        resolve();
      }
    };
    worker.stdout?.on("data", onData);
    worker.stderr?.on("data", (chunk: Buffer) => process.stderr.write(`[qa-worker] ${chunk}`));
    worker.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`QA worker exited before ready (${code})`));
    });
  });
}

async function main() {
  const isolatedBuild = process.argv.includes("--isolated-build");
  const playwrightArgs = process.argv.slice(2).filter((argument) => argument !== "--isolated-build");
  const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
  if (!localMongo(mongoUri)) throw new Error("QA E2E requires a loopback MongoDB URI");
  const runId = `${Date.now()}_${process.pid}`;
  const dbName = `lifeos_qa_${runId}_test`;
  const storageDir = join(process.cwd(), ".data", "qa-runs", runId, "files");
  await mkdir(storageDir, { recursive: true });
  const port = await unusedPort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    MONGODB_URI: mongoUri,
    MONGODB_DB: dbName,
    PRIVATE_STORAGE_DIR: storageDir,
    BETTER_AUTH_URL: baseUrl,
    LIFEOS_E2E_BASE_URL: baseUrl,
    LIFEOS_E2E_USE_BUILD: "1",
    LIFEOS_E2E_ISOLATED: "1",
    LIFEOS_E2E_QA_BROWSERS: "1",
    LIFEOS_QA_DIST_DIR: isolatedBuild ? "1" : "0",
    LIFEOS_QA_SCREENSHOTS_DIR: join(process.cwd(), ".data", "qa-runs", runId, "screenshots"),
  };
  Object.assign(process.env, env);
  const { connectDb, getMongoClient } = await import("../src/core/db/client");
  const { ensureIndexes } = await import("../src/core/db/indexes");
  await ensureIndexes(await connectDb());
  await getMongoClient().close();

  console.log(`QA E2E run ${runId}: database ${dbName}, storage ${storageDir}, server ${baseUrl}`);
  const worker = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/worker.ts"], { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await waitForWorker(worker);
    const runner = spawn(process.execPath, ["node_modules/playwright/cli.js", "test", ...playwrightArgs], { cwd: process.cwd(), env, stdio: "inherit" });
    const code = await new Promise<number>((resolve, reject) => {
      runner.once("error", reject);
      runner.once("exit", (exitCode) => resolve(exitCode ?? 1));
    });
    process.exitCode = code;
  } finally {
    worker.kill("SIGTERM");
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
