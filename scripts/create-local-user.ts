import "./env";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { auth } from "../src/core/auth/auth";
import { connectDb, getMongoClient } from "../src/core/db/client";
import { authIndexesReady } from "../src/core/db/indexes";

function localMongo(uri: string) {
  try {
    const url = new URL(uri);
    return url.protocol === "mongodb:" && url.host.split(",").every((host) =>
      ["127.0.0.1", "localhost", "::1"].includes(host.split(":")[0].replace(/^\[|\]$/g, "")));
  } catch { return false; }
}

async function main() {
  if (process.env.MONGODB_DB !== "lifeos_dev" || !localMongo(process.env.MONGODB_URI || ""))
    throw new Error("LOCAL_USER_REQUIRES_LOOPBACK_LIFEOS_DEV");
  const baseUrl = new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000");
  if (!["localhost", "127.0.0.1"].includes(baseUrl.hostname))
    throw new Error("LOCAL_USER_REQUIRES_LOOPBACK_APP_URL");
  const db = await connectDb();
  if (!await authIndexesReady(db)) throw new Error("Run db:setup first");
  const id = `${Date.now()}_${process.pid}`;
  const email = `lifeos-login-${id}@example.test`;
  const password = `${randomBytes(18).toString("base64url")}A1!`;
  await auth.api.signUpEmail({ body: { email, password, name: "LifeOS Local User" } });
  const verified = await db.collection("user").updateOne({ email }, { $set: { emailVerified: true } });
  if (!verified.matchedCount) throw new Error("LOCAL_USER_NOT_CREATED");
  const folder = join(process.cwd(), ".data", "local-login", id);
  await mkdir(folder, { recursive: true });
  const path = join(folder, "login.txt");
  await writeFile(path, `LifeOS local development account\nURL: ${new URL("/fa/login", baseUrl)}\nEmail: ${email}\nPassword: ${password}\n`,
    { mode: 0o600 });
  console.log(`Verified local development login saved at: ${path}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "LOCAL_USER_CREATION_FAILED");
  process.exitCode = 1;
}).finally(async () => { await getMongoClient().close(); });
