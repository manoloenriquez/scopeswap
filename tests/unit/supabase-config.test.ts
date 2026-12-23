import { describe, expect, it } from "vitest";
import { readSupabaseConfig, sessionCookie } from "@/server/supabase/config";

const all = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_1", SUPABASE_SECRET_KEY: "sb_secret_1" };

describe("choosing the store", () => {
  it("uses SQLite unless Supabase is configured", () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(readSupabaseConfig({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "" })).toBeNull();
    expect(readSupabaseConfig(all)).toEqual({ url: all.SUPABASE_URL, publishableKey: "sb_publishable_1", secretKey: "sb_secret_1" });
  });

  it("stops on half a configuration or swapped keys, without repeating a key", () => {
    expect(() => readSupabaseConfig({ ...all, SUPABASE_SECRET_KEY: "" })).toThrow(/Set SUPABASE_SECRET_KEY,/);
    expect(() => readSupabaseConfig({ SUPABASE_URL: all.SUPABASE_URL })).toThrow(/SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY/);
    const swapped = { ...all, SUPABASE_PUBLISHABLE_KEY: "sb_secret_1", SUPABASE_SECRET_KEY: "sb_publishable_1" };
    expect(() => readSupabaseConfig(swapped)).toThrow(/^SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY are swapped\.$/);
  });

  it("marks the session cookie secure behind https", () => {
    expect(sessionCookie(new Headers())).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false });
    expect(sessionCookie(new Headers({ "x-forwarded-proto": "https" })).secure).toBe(true);
  });
});
