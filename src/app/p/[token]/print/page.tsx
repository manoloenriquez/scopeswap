import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintBar } from "@/components/configurator/print-bar";
import { ProposalDocument } from "@/components/configurator/proposal-document";
import { accentStyle } from "@/lib/color";
import { openClientDesk } from "@/server";
import { snapshotFor } from "@/server/views";

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ items?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const proposal = await (await openClientDesk()).open((await params).token);
  // Browsers use the page title as the suggested PDF name.
  return { title: { absolute: proposal ? `${proposal.content.title}, ${proposal.studio.businessName}` : "Proposal" }, description: null, robots: { index: false, follow: false } };
}

export default async function PrintPage({ params, searchParams }: Props) {
  const proposal = await (await openClientDesk()).open((await params).token);
  if (!proposal) notFound();
  const { items } = await searchParams;
  const snapshot = proposal.acceptance?.snapshot ?? snapshotFor(proposal, typeof items === "string" ? items.split(",").filter(Boolean) : null);
  return (
    <main style={accentStyle(proposal.studio.accentColor)} className="mx-auto max-w-3xl px-5 py-8 sm:px-10 print:max-w-none print:p-0">
      <PrintBar />
      <ProposalDocument studio={proposal.studio} content={proposal.content} snapshot={snapshot} versionNumber={proposal.versionNumber} acceptance={proposal.acceptance} />
    </main>
  );
}
