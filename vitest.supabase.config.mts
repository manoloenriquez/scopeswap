import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";

/** Runs against the local Supabase stack. See tests/supabase/stack.ts. */
export default defineConfig({
  ...base,
  test: { include: ["tests/supabase/**/*.test.ts"], environment: "node", testTimeout: 20_000, hookTimeout: 20_000 },
});
