import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/workspace/sign-in-form";
import { MessagePage } from "@/components/ui/message-page";
import { usesAccounts, workspaceAccess } from "@/server";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const access = await workspaceAccess();
  if (access === "open") redirect("/dashboard");
  if (access === "blocked") {
    return (
      <MessagePage title="This workspace is private">
        <p>It only opens on the computer running ScopeSwap. To use it from another device, set <code className="rounded-sm bg-sunken px-1 text-sm">WORKSPACE_PASSPHRASE</code> and restart.</p>
        <p className="mt-3">Looking for a proposal? Open the full link the studio sent you.</p>
      </MessagePage>
    );
  }
  return (
    <MessagePage title="Sign in to your workspace">
      <SignInForm account={usesAccounts()} />
    </MessagePage>
  );
}
