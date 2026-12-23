import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Configurator } from "@/components/configurator/configurator";
import { ProposalDocument } from "@/components/configurator/proposal-document";
import { ToastProvider } from "@/components/ui/toast";
import { openWorkspace } from "@/server";

export const metadata: Metadata = { title: "Preview" };

export default async function PreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  const workspace = await openWorkspace();
  const { id } = await params;
  const { version } = await searchParams;
  const detail = await workspace.detail(id);
  if (!detail) notFound();
  // An accepted proposal previews what was accepted, unless a revision is in progress.
  const number = version ? Number(version) : detail.locked ? detail.current!.number : null;
  const proposal = number === null ? await workspace.previewDraft(id) : await workspace.previewVersion(id, number);
  if (!proposal) notFound();
  return (
    <div className="[--toast-offset:6rem] min-[62rem]:[--toast-offset:0px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-ink px-4 py-2.5 text-sm text-white sm:px-6">
        <Link href={version || detail.locked ? `/proposals/${id}` : `/proposals/${id}/edit`} className="inline-flex items-center gap-1.5 font-medium focus-visible:outline-white"><ArrowLeft className="size-4" /> Back</Link>
        <p className="text-white/75">{number === null ? "Preview of your draft, as your client will see it." : `Version ${number}, as published.`} Nothing here is sent or counted as a view.</p>
      </div>
      {proposal.acceptance ? (
        <main className="mx-auto max-w-3xl px-5 py-12 sm:px-10">
          <ProposalDocument studio={proposal.studio} content={proposal.content} snapshot={proposal.acceptance.snapshot} versionNumber={proposal.versionNumber} acceptance={proposal.acceptance} />
        </main>
      ) : (
        <ToastProvider><Configurator proposal={proposal} /></ToastProvider>
      )}
    </div>
  );
}
