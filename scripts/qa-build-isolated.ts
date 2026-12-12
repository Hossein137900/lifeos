import "./env";
import { spawn } from "node:child_process";

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  cwd: process.cwd(), env: { ...process.env, LIFEOS_QA_DIST_DIR: "1" }, stdio: "inherit",
});
child.once("error", (error) => { console.error(error.message); process.exitCode = 1; });
child.once("exit", (code) => { process.exitCode = code ?? 1; });
