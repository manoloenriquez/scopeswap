import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
import { localStack } from "./tests/supabase/stack";

const PORT = 4462;
const { url, publishableKey, secretKey } = localStack();

/** The built app, connected to the local Supabase stack. */
export default defineConfig({
  ...base,
  testDir: "tests/supabase",
  testMatch: "*.spec.ts",
  outputDir: "test-results/supabase",
  use: { ...base.use, baseURL: `http://127.0.0.1:${PORT}` },
  webServer: {
    command: `node_modules/.bin/next start -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/sign-in`,
    // The SQLite path can't be created, so touching the local store by mistake fails loudly.
    env: { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_SECRET_KEY: secretKey, SCOPESWAP_DB: "/dev/null/scopeswap.db", WORKSPACE_PASSPHRASE: "" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
