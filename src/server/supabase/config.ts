import type { CookieOptionsWithName } from "@supabase/ssr";

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
  /** Bypasses row level security. Never leaves the server. */
  secretKey: string;
}

/** Null means SQLite. Half a configuration is a mistake, so it stops the app instead of quietly using the wrong store. */
export function readSupabaseConfig(env: Record<string, string | undefined> = process.env): SupabaseConfig | null {
  const names = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"] as const;
  const missing = names.filter((name) => !env[name]);
  if (missing.length === names.length) return null;
  if (missing.length > 0) throw new Error(`Supabase is only partly configured. Set ${missing.join(" and ")}, or remove the other SUPABASE_ variables to use SQLite.`);
  if (env.SUPABASE_PUBLISHABLE_KEY!.startsWith("sb_secret_") || env.SUPABASE_SECRET_KEY!.startsWith("sb_publishable_")) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY are swapped.");
  }
  return { url: env.SUPABASE_URL!, publishableKey: env.SUPABASE_PUBLISHABLE_KEY!, secretKey: env.SUPABASE_SECRET_KEY! };
}

export const SCHEMA = "scopeswap";

/** The proxy and the server must agree on these, or one cannot read the other's session. */
export const sessionCookie = (headers: { get(name: string): string | null }): CookieOptionsWithName => ({
  // Cookies ignore ports, so the default name would clash with any other local Supabase app.
  name: "scopeswap-account",
  path: "/",
  sameSite: "lax",
  httpOnly: true,
  secure: headers.get("x-forwarded-proto") === "https",
});
