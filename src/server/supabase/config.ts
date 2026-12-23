import type { CookieOptionsWithName } from "@supabase/ssr";
import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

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

/**
 * Left alone, the auth library retries a failed renewal for 25 seconds while the page waits. This
 * gives up after one attempt of at most eight seconds. It answers 429 because that is the one
 * temporary failure the library doesn't retry. A reply that isn't JSON comes from something in
 * between, such as a gateway, and says nothing either. Requests for data pass through untouched.
 */
export const sessionFetch: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!new URL(url).pathname.startsWith("/auth/")) return fetch(input, init);
  try {
    const reply = await fetch(input, { ...init, signal: AbortSignal.timeout(8000) });
    if (reply.status === 204) return reply;
    // Read here, so the time limit covers the body as well.
    const body = await reply.text();
    JSON.parse(body);
    if (reply.status < 500) return new Response(body, { status: reply.status, headers: reply.headers });
  } catch {
    // Unreachable, too slow, or not JSON.
  }
  return Response.json({ error_code: "unavailable", msg: "The sign-in service could not be reached." }, { status: 429 });
};

/**
 * Supabase is down, unreachable or limiting us, which says nothing about who is signed in. The
 * library drops the session on some of these, so callers must not let it delete the cookies.
 */
export const isTemporary = (error: AuthError | null) => error !== null && (isAuthRetryableFetchError(error) || error.status === 429 || (error.status ?? 0) >= 500);
