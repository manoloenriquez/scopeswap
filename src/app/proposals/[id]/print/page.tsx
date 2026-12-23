import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintBar } from "@/components/configurator/print-bar";
import { ProposalDocument } from "@/components/configurator/proposal-document";
import { accentStyle } from "@/lib/color";
import { openWorkspace } from "@/server";
import { snapshotFor } from "@/server/views";

type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  const workspace = await openWorkspace();
  const detail = await workspace.detail(id);
  if (!detail) return null;
  return detail.current ? workspace.previewVersion(id, detail.current.number) : workspace.previewDraft(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const proposal = await load((await params).id);
  return { title: { absolute: proposal ? `${proposal.content.title}, ${proposal.studio.businessName}` : "Proposal" } };
}

export default async function OwnerPrintPage({ params }: Props) {
  const proposal = await load((await params).id);
  if (!proposal) notFound();
  return (
    <main style={accentStyle(proposal.studio.accentColor)} className="mx-auto max-w-3xl px-5 py-8 sm:px-10 print:max-w-none print:p-0">
      <PrintBar />
      <ProposalDocument studio={proposal.studio} content={proposal.content} snapshot={proposal.acceptance?.snapshot ?? snapshotFor(proposal, null)} versionNumber={proposal.versionNumber} acceptance={proposal.acceptance} />
    </main>
  );
}
