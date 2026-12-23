import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 4461;
/** Every run starts from its own empty database, so your workspace is never touched. */
const db = process.env.E2E_DB ?? join(tmpdir(), `scopeswap-e2e-${Date.now()}.db`);
process.env.E2E_DB = db;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure", permissions: ["clipboard-read", "clipboard-write"] },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `node_modules/.bin/next start -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/demo`,
    // Blank values win over any .env.local, so a real Supabase project is never used here.
    env: { SCOPESWAP_DB: db, SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "", WORKSPACE_PASSPHRASE: "" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
