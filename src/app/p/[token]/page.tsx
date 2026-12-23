import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Printer } from "lucide-react";
import { Configurator } from "@/components/configurator/configurator";
import { ProposalDocument } from "@/components/configurator/proposal-document";
import { buttonClass } from "@/components/ui/button";
import { ToastProvider } from "@/components/ui/toast";
import { accentStyle } from "@/lib/color";
import { openClientDesk } from "@/server";

type Props = { params: Promise<{ token: string }> };
const load = cache(async (token: string) => (await openClientDesk()).open(token));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const proposal = await load((await params).token);
  return {
    title: { absolute: proposal ? `${proposal.content.title} · ${proposal.studio.businessName}` : "Proposal" },
    description: null,
    robots: { index: false, follow: false },
  };
}

export default async function PublicProposalPage({ params }: Props) {
  const { token } = await params;
  const proposal = await load(token);
  if (!proposal) notFound();

  if (proposal.acceptance) {
    const { acceptance, studio, content } = proposal;
    return (
      <main style={accentStyle(studio.accentColor)} className="mx-auto max-w-3xl px-5 py-8 sm:px-10 sm:py-14">
        <div className="mb-10 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-ink px-5 py-4 text-white print:hidden">
          <div>
            <p className="font-semibold">The project is confirmed</p>
            <p className="text-sm text-white/75">Keep this link. It always shows what was agreed.</p>
          </div>
          <a href={`/p/${token}/print`} target="_blank" rel="noreferrer" className={buttonClass("secondary", "md", "border-transparent")}><Printer /> Save as PDF</a>
        </div>
        <ProposalDocument studio={studio} content={content} snapshot={acceptance.snapshot} versionNumber={proposal.versionNumber} acceptance={acceptance} />
      </main>
    );
  }
  return (
    <div className="[--toast-offset:6rem] min-[62rem]:[--toast-offset:0px]">
      <ToastProvider>
        <Configurator proposal={proposal} token={token} />
      </ToastProvider>
    </div>
  );
}
