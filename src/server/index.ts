import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { join } from "node:path";
import { isLocalRequest, isValidSession, SESSION_COOKIE } from "./access";
import { DEMO_SETTINGS, demoToken, resetDemo } from "./demo/seed";
import type { ClientRepository, WorkspaceRepository } from "./repository";
import { ClientService, WorkspaceService } from "./services";
import { SqliteRepository } from "./sqlite/repository";
import { isTemporary, readSupabaseConfig, type SupabaseConfig } from "./supabase/config";
import { SupabaseClientRepository, SupabaseWorkspaceRepository } from "./supabase/repository";
import { currentAccount, requestClient, serviceClient, starterSettings } from "./supabase/session";

/**
 * Two stores. With the SUPABASE_ variables set, people sign in to accounts and each has a
 * workspace of their own. Without them there is one local workspace in a SQLite file.
 */
const supabase = (): SupabaseConfig | null => (store.__scopeswapSupabase ??= { config: readSupabaseConfig() }).config;
export const usesAccounts = () => supabase() !== null;

const store = globalThis as typeof globalThis & { __scopeswap?: Promise<SqliteRepository>; __scopeswapSupabase?: { config: SupabaseConfig | null } };

/** Opens the database on first use and seeds the sample studio into an empty one. */
function local(): Promise<SqliteRepository> {
  store.__scopeswap ??= (async () => {
    const path = process.env.SCOPESWAP_DB || join(/* turbopackIgnore: true */ process.cwd(), "data", "scopeswap.db");
    const repo = new SqliteRepository(path);
    if (repo.initialize(DEMO_SETTINGS)) await resetDemo(repo);
    return repo;
  })().catch((error) => {
    store.__scopeswap = undefined;
    throw error;
  });
  return store.__scopeswap;
}

export const passphrase = () => process.env.WORKSPACE_PASSPHRASE || null;

/** The caller's workspace, or why they can't have it. */
const access = cache(async (): Promise<WorkspaceRepository | "sign_in" | "blocked"> => {
  const config = supabase();
  if (config) {
    const account = await currentAccount(config);
    return account ? new SupabaseWorkspaceRepository(account.client, serviceClient(config), account.id, starterSettings(account.email)) : "sign_in";
  }
  const secret = passphrase();
  if (!secret) return isLocalRequest(await headers()) ? local() : "blocked";
  return isValidSession(secret, (await cookies()).get(SESSION_COOKIE)?.value) ? local() : "sign_in";
});

export async function workspaceAccess(): Promise<"open" | "sign_in" | "blocked"> {
  const found = await access();
  return typeof found === "string" ? found : "open";
}

/** The only way to reach private data. Pages and actions both go through here. */
export async function openWorkspace(): Promise<WorkspaceService> {
  const found = await access();
  if (typeof found === "string") redirect("/sign-in");
  return new WorkspaceService(found);
}

/** What a share link can reach. Needs no session. */
export async function openClientDesk(): Promise<ClientService> {
  const config = supabase();
  const repo: ClientRepository = config ? new SupabaseClientRepository(serviceClient(config)) : await local();
  return new ClientService(repo);
}

/** Returns what went wrong, or null once the session cookie is set. */
export async function signInToAccount(email: string, password: string): Promise<string | null> {
  const { error } = await (await requestClient(supabase()!, { writeCookies: true })).auth.signInWithPassword({ email, password });
  if (!error) return null;
  if (error.status === 429 && error.code !== "unavailable") return "Too many attempts. Wait a few minutes and try again.";
  if (error.code === "email_not_confirmed") return "This email address hasn't been confirmed yet.";
  if (!isTemporary(error)) return "That email and password don't match an account.";
  console.error("Supabase sign-in failed:", error.message);
  return "Signing in isn't working right now. Try again in a moment.";
}

/** Ends this session only, so other devices stay signed in. */
export async function signOutOfAccount(): Promise<void> {
  await (await requestClient(supabase()!, { writeCookies: true })).auth.signOut({ scope: "local" });
}

/** Samples exist only in the local store. */
export async function resetDemoData(): Promise<void> {
  await openWorkspace();
  await resetDemo(await local());
}

export async function currentDemoToken(): Promise<string | null> {
  if (usesAccounts()) return null;
  return demoToken(await local(), (await workspaceAccess()) === "open");
}
