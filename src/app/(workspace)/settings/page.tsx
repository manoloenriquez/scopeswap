import type { Metadata } from "next";
import { DemoPanel, SettingsForm } from "@/components/workspace/settings-form";
import { openWorkspace, usesAccounts } from "@/server";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const settings = await (await openWorkspace()).settings();
  return (
    <div className="mx-auto max-w-[960px] px-4 pt-8 pb-24 sm:px-8 sm:pt-10">
      <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.035em]">Settings</h1>
      <p className="mt-1 text-ink-2">Defaults for new proposals and how you appear to clients. Published versions keep the details they were published with.</p>
      <SettingsForm initial={settings} />
      {!usesAccounts() && <DemoPanel />}
    </div>
  );
}
