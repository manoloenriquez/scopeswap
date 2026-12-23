import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { join } from "node:path";
import { isLocalRequest, isValidSession, SESSION_COOKIE } from "./access";
import { DEMO_SETTINGS, demoToken, resetDemo } from "./demo/seed";
import { ClientService, WorkspaceService } from "./services";
import { SqliteRepository } from "./sqlite/repository";

const store = globalThis as typeof globalThis & { __scopeswap?: Promise<SqliteRepository> };

/** Opens the database on first use and seeds the sample studio into an empty one. */
function repository(): Promise<SqliteRepository> {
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

export const workspaceAccess = cache(async (): Promise<"open" | "sign_in" | "blocked"> => {
  const secret = passphrase();
  if (!secret) return isLocalRequest(await headers()) ? "open" : "blocked";
  return isValidSession(secret, (await cookies()).get(SESSION_COOKIE)?.value) ? "open" : "sign_in";
});

/** The only way to reach private data. Pages and actions both go through here. */
export async function openWorkspace(): Promise<WorkspaceService> {
  if ((await workspaceAccess()) !== "open") redirect("/sign-in");
  return new WorkspaceService(await repository());
}

/** What a share link can reach. Needs no session. */
export async function openClientDesk(): Promise<ClientService> {
  return new ClientService(await repository());
}

export async function resetDemoData(): Promise<void> {
  await openWorkspace();
  await resetDemo(await repository());
}

export async function currentDemoToken(): Promise<string | null> {
  return demoToken(await repository(), (await workspaceAccess()) === "open");
}
