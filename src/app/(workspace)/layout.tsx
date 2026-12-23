import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/actions/workspace";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { ToastProvider } from "@/components/ui/toast";
import { WorkspaceNav } from "@/components/workspace/nav";
import { openWorkspace, passphrase, usesAccounts } from "@/server";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const settings = await (await openWorkspace()).settings();
  return (
    <ToastProvider>
      <a href="#main" className="sr-only z-50 rounded-md bg-ink px-3 py-2 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="border-b border-line print:hidden">
        <div className="mx-auto flex h-14 max-w-[1280px] has-[[data-wide]]:max-w-[1480px] items-center gap-6 px-4 sm:px-8">
          <Link href="/dashboard" aria-label="ScopeSwap, all proposals" className="rounded-sm"><Logo /></Link>
          <WorkspaceNav />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-ink-2 sm:block">{settings.businessName}</span>
            {(usesAccounts() || passphrase()) && <form action={signOutAction}><Button type="submit" variant="ghost" size="sm">Sign out</Button></form>}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="outline-none">{children}</main>
    </ToastProvider>
  );
}
