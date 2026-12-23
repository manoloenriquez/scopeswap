import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import type { Settings } from "@/domain/schema";
import { isTemporary, SCHEMA, sessionCookie, sessionFetch, type SupabaseConfig } from "./config";

export interface Account {
  id: string;
  email: string;
  /** Acts as the signed-in user, so row level security applies to everything it does. */
  client: SupabaseClient;
}

/**
 * One client per request. It carries that request's cookies, so it must never be shared. Only
 * signing in and out may change them: renewing a session is the job of src/proxy.ts.
 */
export async function requestClient(config: SupabaseConfig, { writeCookies }: { writeCookies: boolean }): Promise<SupabaseClient> {
  const jar = await cookies();
  return createServerClient(config.url, config.publishableKey, {
    db: { schema: SCHEMA },
    global: { fetch: sessionFetch },
    cookieOptions: sessionCookie(await headers()),
    cookies: {
      getAll: () => jar.getAll(),
      setAll(list) {
        if (writeCookies) for (const { name, value, options } of list) jar.set(name, value, options);
      },
    },
  }) as unknown as SupabaseClient;
}

/**
 * Who is signed in, or null. `getClaims` verifies the token's signature; the cookie alone proves
 * nothing. An outage throws: treating it as signed out would send a signed-in person away.
 */
export const currentAccount = cache(async (config: SupabaseConfig): Promise<Account | null> => {
  const client = await requestClient(config, { writeCookies: false });
  const { data, error } = await client.auth.getClaims();
  if (isTemporary(error)) throw new Error("The sign-in service could not be reached.", { cause: error });
  const claims = data?.claims;
  if (!claims?.sub || claims.is_anonymous) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "", client };
});

let service: SupabaseClient | undefined;
/** Holds the secret key and no session, so one can serve every request. */
export function serviceClient(config: SupabaseConfig): SupabaseClient {
  service ??= createClient(config.url, config.secretKey, {
    db: { schema: SCHEMA },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as SupabaseClient;
  return service;
}

/** A new account's workspace. The owner replaces these in Settings. */
export function starterSettings(email: string): Settings {
  return {
    ownerName: email.split("@")[0]!.slice(0, 120) || "Owner",
    ownerRole: "",
    email: email.length <= 200 ? email : "",
    businessName: "My studio",
    location: "",
    timezone: "Asia/Manila",
    defaultCurrency: "PHP",
    capacityHoursPerWeek: 40,
    accentColor: "#3F3DD9",
    defaultTerms: "",
    logoDataUrl: null,
  };
}
