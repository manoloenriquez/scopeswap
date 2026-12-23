import { DEMO_SETTINGS } from "@/server/demo/seed";
import { SupabaseClientRepository, SupabaseWorkspaceRepository } from "@/server/supabase/repository";
import { storeContract } from "../contract/store";
import { asServer, localStack, newAccount } from "./stack";

const stack = localStack();

storeContract("Supabase", async () => {
  const account = await newAccount(stack);
  const workspace = new SupabaseWorkspaceRepository(account.client, asServer(stack), account.id, DEMO_SETTINGS);
  await workspace.getWorkspace();
  return { workspace, client: new SupabaseClientRepository(asServer(stack)), close: () => {} };
});
