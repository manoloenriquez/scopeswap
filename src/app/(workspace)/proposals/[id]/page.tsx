import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft } from "lucide-react";
import { ConfigurationRecordTable } from "@/components/configurator/proposal-document";
import { StatusLabel } from "@/components/ui/status";
import { ActivityList } from "@/components/workspace/activity";
import { ProposalHeaderActions, ReviseButton, SharePanel } from "@/components/workspace/proposal-actions";
import { formatMoney } from "@/domain/money";
import { suggestedSelection } from "@/domain/selection";
import { formatDay, formatMoment, plural, relativeTime } from "@/lib/dates";
import { openWorkspace } from "@/server";
import { buildSnapshot, toPublicContent } from "@/server/views";

type Props = { params: Promise<{ id: string }> };
const load = cache(async (id: string) => (await openWorkspace()).detail(id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.proposal.draft.title || "Proposal" };
}

export default async function ProposalPage({ params }: Props) {
  const detail = await load((await params).id);
  if (!detail) notFound();
  const { proposal, status, locked, current, versions, acceptances, configurations, activity, today } = detail;
  // Once accepted, the page speaks for the agreed version. Kept changes are offered separately.
  const title = (locked ? current?.content.title : proposal.draft.title) || "Untitled proposal";
  const now = new Date().toISOString();
  const content = current?.content ?? proposal.draft;
  const timezone = current?.studio.timezone ?? "UTC";
  const accepted = acceptances.find((a) => a.versionId === current?.id);
  const snapshot = accepted?.snapshot ?? buildSnapshot(content, suggestedSelection(content).ids, today);
  const suggestedTotal = current?.suggestedTotalMinor ?? snapshot.totalMinor;

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 pb-20 sm:px-8">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 rounded-sm text-sm text-ink-2 hover:text-ink"><ArrowLeft className="size-4" /> Proposals</Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.035em] break-words">{title}</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-2">
            <StatusLabel status={status} />
            <span>{[content.client.name, content.client.company].filter(Boolean).join(", ")}</span>
            {proposal.archivedAt && <span className="text-caution">Archived</span>}
            {current && proposal.draftDirty && <span className="text-caution">Unpublished changes</span>}
          </p>
        </div>
        <ProposalHeaderActions id={proposal.id} title={title} locked={locked} dirty={proposal.draftDirty} archived={proposal.archivedAt !== null} canDelete={acceptances.length === 0} />
      </div>

      <div className="mt-8 grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-12">
          {accepted && (
            <section aria-labelledby="accepted" className="rounded-lg border border-positive/40 bg-positive/5 px-5 py-4" data-testid="acceptance">
              <h2 id="accepted" className="font-semibold text-positive">Accepted by {accepted.clientName}</h2>
              <p className="mt-0.5 text-sm text-ink-2">
                {formatMoment(accepted.acceptedAt, timezone)}, version {accepted.versionNumber}.
                {accepted.snapshot.totalMinor !== suggestedTotal && ` ${formatMoney(Math.abs(accepted.snapshot.totalMinor - suggestedTotal), content.currency)} ${accepted.snapshot.totalMinor > suggestedTotal ? "above" : "below"} your suggestion.`}
              </p>
              <p className="mt-2 text-xs text-ink-3">Reference {accepted.id}. An in-app confirmation, not a certified electronic signature.</p>
            </section>
          )}

          {locked && proposal.draftDirty && (
            <section aria-labelledby="kept" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-strong px-5 py-4">
              <div>
                <h2 id="kept" className="font-semibold">You had unpublished changes</h2>
                <p className="mt-0.5 text-sm text-ink-2">They are not part of what was accepted, and your client hasn&apos;t seen them.</p>
              </div>
              <ReviseButton id={proposal.id} from={{ keepDraft: true }} dirty={false}>Continue those changes</ReviseButton>
            </section>
          )}

          {configurations.length > 0 && (
            <section aria-labelledby="requests">
              <h2 id="requests" className="font-semibold">From your client</h2>
              <ul className="mt-3 border-t border-line">
                {configurations.map((r) => {
                  const source = versions.find((v) => v.id === r.versionId)!;
                  const suggested = new Set(suggestedSelection(source.content).ids);
                  const names = new Map(source.content.deliverables.map((d) => [d.id, d.title]));
                  const added = r.snapshot.selectedIds.filter((id) => !suggested.has(id));
                  const removed = [...suggested].filter((id) => !r.snapshot.selectedIds.includes(id));
                  const diff = r.snapshot.totalMinor - source.suggestedTotalMinor;
                  return (
                    <li key={r.id} className="border-b border-line py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <p><span className="font-medium">{r.clientName}</span> <span className="text-sm text-ink-3">{relativeTime(r.createdAt, now)}, on version {r.versionNumber}</span></p>
                        <p className="font-medium">{formatMoney(r.snapshot.totalMinor, r.snapshot.currency)} {diff !== 0 && <span className="text-sm font-normal text-ink-3">({diff > 0 ? "+" : "−"}{formatMoney(Math.abs(diff), r.snapshot.currency)})</span>}</p>
                      </div>
                      {r.message && <p className="mt-1.5 max-w-[62ch] whitespace-pre-line">{r.message}</p>}
                      <p className="mt-1.5 text-sm text-ink-2">
                        {added.length + removed.length === 0 ? "Matches your suggested scope." : [
                          added.length > 0 && `Added ${added.map((id) => names.get(id)).join(", ")}.`,
                          removed.length > 0 && `Left out ${removed.map((id) => names.get(id)).join(", ")}.`,
                        ].filter(Boolean).join(" ")}
                      </p>
                      <ReviseButton id={proposal.id} from={{ configurationId: r.id }} dirty={proposal.draftDirty} className="mt-3">Revise from this</ReviseButton>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-labelledby="scope">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id="scope" className="font-semibold">{accepted ? "Accepted configuration" : "Suggested configuration"}</h2>
              <p className="text-sm text-ink-3">{snapshot.lines.length} of {plural(content.deliverables.length, "item")}</p>
            </div>
            {snapshot.lines.length > 0 ? <ConfigurationRecordTable snapshot={snapshot} content={toPublicContent(content)} /> : <p className="mt-2 text-ink-2">No deliverables yet. Open the editor to add some.</p>}
          </section>
        </div>

        <aside className="space-y-10">
          {current && <SharePanel id={proposal.id} token={proposal.shareToken} disabled={proposal.archivedAt !== null && status !== "accepted"} />}
          <section aria-labelledby="versions">
            <h2 id="versions" className="font-semibold">Versions</h2>
            {versions.length === 0 ? <p className="mt-2 text-sm text-ink-3">Not published yet.</p> : (
              <ol className="mt-3 space-y-3 text-sm">
                {versions.map((v) => {
                  const taken = acceptances.find((a) => a.versionId === v.id);
                  return (
                    <li key={v.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/proposals/${proposal.id}/preview?version=${v.number}`} className="font-medium underline-offset-2 hover:underline">Version {v.number}</Link>
                        {v.id === current?.id && <span className="ml-2 text-xs text-accent">Live</span>}
                        {taken && <span className="ml-2 text-xs text-positive">Accepted</span>}
                        <span className="block text-ink-3">{formatDay(v.publishedAt.slice(0, 10))}, {formatMoney(taken?.snapshot.totalMinor ?? v.suggestedTotalMinor, v.content.currency)}</span>
                      </div>
                      {v.id !== current?.id && <ReviseButton id={proposal.id} from={{ versionId: v.id }} dirty={proposal.draftDirty} quiet>Restore</ReviseButton>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          {proposal.draft.internalNotes && (
            <section aria-labelledby="notes"><h2 id="notes" className="font-semibold">Private notes</h2><p className="mt-2 text-sm whitespace-pre-line text-ink-2">{proposal.draft.internalNotes}</p></section>
          )}
          <section aria-labelledby="activity"><h2 id="activity" className="mb-3 font-semibold">Activity</h2><ActivityList items={activity} now={now} /></section>
        </aside>
      </div>
    </div>
  );
}
