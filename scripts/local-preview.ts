import "./env";
import { spawn } from "node:child_process";
import { createServer } from "node:net";

const port = 7202;
const url = `http://127.0.0.1:${port}`;

async function main() {
  if (process.env.MONGODB_DB !== "lifeos_dev") throw new Error("LOCAL_PREVIEW_REQUIRES_LIFEOS_DEV");
  const uri = new URL(process.env.MONGODB_URI || "");
  if (uri.protocol !== "mongodb:" || !["127.0.0.1", "localhost"].includes(uri.hostname))
    throw new Error("LOCAL_PREVIEW_REQUIRES_LOOPBACK_MONGO");
  const socket = createServer();
  await new Promise<void>((resolve, reject) => socket.once("error", reject).listen(port, "127.0.0.1", resolve));
  await new Promise<void>((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start",
    "--hostname", "127.0.0.1", "--port", String(port)],
  { cwd: process.cwd(), env: { ...process.env, BETTER_AUTH_URL: url }, stdio: "ignore" });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (app.exitCode !== null) throw new Error("LOCAL_PREVIEW_EXITED");
      try {
        const response = await fetch(`${url}/fa/login`, { signal: AbortSignal.timeout(2000) });
        if (response.status < 500) { ready = true; break; }
      } catch { /* Wait for the app. */ }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error("LOCAL_PREVIEW_NOT_READY");
    console.log(`Local development preview ready: ${url}/fa/login`);
    await new Promise<void>((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
      app.once("exit", resolve);
    });
  } finally { app.kill("SIGTERM"); }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "LOCAL_PREVIEW_FAILED");
  process.exitCode = 1;
});
