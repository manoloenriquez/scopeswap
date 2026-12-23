import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SCHEMA, type SupabaseConfig } from "@/server/supabase/config";

/** Reads the running local stack. These tests write freely, so they refuse any other address. */
export function localStack(): SupabaseConfig & { jwtSecret: string } {
  let output: string;
  try {
    output = execFileSync("node_modules/.bin/supabase", ["status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    throw new Error("The local Supabase stack isn't running. Start it with: pnpm db:start");
  }
  const value = (name: string) => new RegExp(`^${name}="?([^"\\n]+)"?$`, "m").exec(output)?.[1] ?? "";
  const stack = { url: value("API_URL"), publishableKey: value("PUBLISHABLE_KEY"), secretKey: value("SECRET_KEY"), jwtSecret: value("JWT_SECRET") };
  if (new URL(stack.url).hostname !== "127.0.0.1") throw new Error(`Refusing to test against ${stack.url}.`);
  return stack;
}

const stateless = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const connect = (url: string, key: string, fetch?: typeof globalThis.fetch, token?: string) =>
  createClient(url, key, { db: { schema: SCHEMA }, auth: stateless, global: { fetch, headers: token ? { Authorization: `Bearer ${token}` } : {} } }) as unknown as SupabaseClient;

export const asServer = (stack: SupabaseConfig, fetch?: typeof globalThis.fetch) => connect(stack.url, stack.secretKey, fetch);
export const asVisitor = (stack: SupabaseConfig) => connect(stack.url, stack.publishableKey);

/** Creates an account the way an operator would, and signs in to it. */
export async function newAccount(stack: SupabaseConfig, fetch?: typeof globalThis.fetch) {
  const email = `owner-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await asServer(stack).auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const client = connect(stack.url, stack.publishableKey, fetch);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id: data.user.id, email, password, client };
}

/** A signed token for an anonymous Supabase user, as a project with anonymous sign-ins would issue. */
export function asAnonymousUser(stack: ReturnType<typeof localStack>, id: string = randomUUID()) {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 600;
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: id, role: "authenticated", aud: "authenticated", is_anonymous: true, exp })}`;
  return connect(stack.url, stack.publishableKey, undefined, `${body}.${createHmac("sha256", stack.jwtSecret).update(body).digest("base64url")}`);
}
