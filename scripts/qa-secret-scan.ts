import "./env";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const keys = ["BETTER_AUTH_SECRET", "S3_ACCESS_KEY", "S3_ACCESS_KEY_ID", "S3_SECRET_KEY",
  "S3_SECRET_ACCESS_KEY", "SMTP_PASS", "ARZHAAM_APP_KEY", "OPEN_METEO_API_KEY"];

async function* files(root: string): AsyncGenerator<string> {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

async function main() {
  const secrets = keys.map((key) => ({ key, value: process.env[key] || "" }))
    .filter((entry) => entry.value.length >= 8);
  const root = join(process.cwd(), ".next", "static");
  let scanned = 0;
  for await (const path of files(root)) {
    const data = await readFile(path);
    scanned++;
    for (const secret of secrets) {
      if (data.includes(Buffer.from(secret.value))) throw new Error(`CLIENT_BUNDLE_SECRET_FOUND: ${secret.key}`);
    }
  }
  console.log(`Client bundle secret scan passed: ${scanned} files, ${secrets.length} configured sensitive values`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "SECRET_SCAN_FAILED");
  process.exitCode = 1;
});
