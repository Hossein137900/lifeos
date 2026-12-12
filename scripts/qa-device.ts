import "./env";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

function localMongo(uri: string) {
  try {
    const parsed = new URL(uri);
    const hosts = parsed.host.split(",").map((host) => host.split(":")[0].replace(/^\[|\]$/g, ""));
    return parsed.protocol === "mongodb:" && hosts.every((host) => ["127.0.0.1", "localhost", "::1"].includes(host));
  } catch { return false; }
}

async function unusedPort(): Promise<number> {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => socket.once("error", reject).listen(0, "0.0.0.0", resolve));
  const address = socket.address();
  if (!address || typeof address === "string") throw new Error("QA_DEVICE_PORT_UNAVAILABLE");
  await new Promise<void>((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function main() {
  const ip = process.env.LIFEOS_QA_DEVICE_HOST || "";
  const octets = ip.split(".").map(Number);
  if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255) ||
      !((octets[0] === 192 && octets[1] === 168) || octets[0] === 10 ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)))
    throw new Error("Set LIFEOS_QA_DEVICE_HOST to a private LAN IPv4 address");
  const mongoUri = process.env.MONGODB_URI || "";
  if (!localMongo(mongoUri)) throw new Error("QA device preview requires loopback MongoDB");
  const runId = `${Date.now()}_${process.pid}`;
  const root = join(process.cwd(), ".data", "qa-device", runId);
  const storageDir = join(root, "files");
  const database = `lifeos_device_${runId}_test`;
  const port = await unusedPort();
  const url = `http://${ip}:${port}`;
  await mkdir(storageDir, { recursive: true });
  const env = { ...process.env, MONGODB_URI: mongoUri, MONGODB_DB: database,
    PRIVATE_STORAGE_DIR: storageDir, STORAGE_DRIVER: "local", BETTER_AUTH_URL: url };
  Object.assign(process.env, env);
  const [{ connectDb, getMongoClient }, { ensureIndexes }, { auth }] = await Promise.all([
    import("../src/core/db/client"), import("../src/core/db/indexes"), import("../src/core/auth/auth"),
  ]);
  const db = await connectDb();
  await ensureIndexes(db);
  const email = `lifeos-device-${runId}@example.test`;
  const password = `${randomBytes(18).toString("base64url")}A1!`;
  await auth.api.signUpEmail({ body: { email, password, name: "Device QA" } });
  const verified = await db.collection("user").updateOne({ email }, { $set: { emailVerified: true } });
  if (!verified.matchedCount) throw new Error("QA_DEVICE_ACCOUNT_CREATION_FAILED");
  const credentialsPath = join(root, "login.txt");
  await writeFile(credentialsPath, `LifeOS device QA\nURL: ${url}/fa/login\nEmail: ${email}\nPassword: ${password}\n`, { mode: 0o600 });
  await getMongoClient().close();
  const worker = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/worker.ts"],
    { cwd: process.cwd(), env, stdio: "ignore" });
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0",
    "--port", String(port)], { cwd: process.cwd(), env, stdio: "ignore" });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (app.exitCode !== null || worker.exitCode !== null) throw new Error("QA_DEVICE_PROCESS_EXITED");
      try {
        const response = await fetch(`${url}/fa/login`, { signal: AbortSignal.timeout(2000) });
        if (response.status < 500) { ready = true; break; }
      } catch { /* Wait for the LAN server to start. */ }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error("QA_DEVICE_PREVIEW_NOT_READY");
    console.log(`QA device preview ready: ${url}/fa/login`);
    console.log(`Isolated database: ${database}`);
    console.log(`Test login saved at: ${credentialsPath}`);
    console.log("HTTP LAN preview: PWA install, microphone permission and Push still require a trusted HTTPS origin.");
    await new Promise<void>((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
      app.once("exit", resolve);
      worker.once("exit", resolve);
    });
  } finally {
    app.kill("SIGTERM");
    worker.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "QA_DEVICE_FAILED");
  process.exitCode = 1;
});
