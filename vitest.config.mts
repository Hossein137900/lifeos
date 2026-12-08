import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": process.cwd() } },
  test: { testTimeout: 120000, hookTimeout: 120000 },
});
