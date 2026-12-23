import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Builder } from "@/components/builder/builder";
import type { BuilderSection } from "@/domain/publish-checks";
import { openWorkspace } from "@/server";
import { studioOf } from "@/server/services";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };
const TABS: readonly BuilderSection[] = ["basics", "scope", "pricing", "payments", "terms"];

export const metadata: Metadata = { title: "Edit proposal" };

export default async function EditPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { tab } = await searchParams;
  const workspace = await openWorkspace();
  const detail = await workspace.detail(id);
  if (!detail) notFound();
  if (detail.locked) redirect(`/proposals/${id}`);
  const { proposal, current, today } = detail;
  return (
    <Builder
      key={id}
      id={id}
      initial={proposal.draft}
      revision={proposal.revision}
      studio={studioOf(await workspace.settings())}
      liveVersion={current?.number ?? null}
      revising={proposal.status === "accepted"}
      today={today}
      initialTab={TABS.find((t) => t === tab) ?? "basics"}
    />
  );
}
