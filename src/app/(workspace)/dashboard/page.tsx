import type { Metadata } from "next";
import { ActivityList } from "@/components/workspace/activity";
import { NewProposal } from "@/components/workspace/new-proposal";
import { ProposalTable } from "@/components/workspace/proposal-table";
import { formatMoney } from "@/domain/money";
import { plural } from "@/lib/dates";
import { openWorkspace } from "@/server";
import type { Metrics } from "@/server/services";

export const metadata: Metadata = { title: "Proposals" };

export default async function DashboardPage() {
  const { rows, metrics, activity, settings } = await (await openWorkspace()).dashboard();
  const now = new Date().toISOString();
  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-8 pb-20 sm:px-8 sm:pt-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.035em]">Proposals</h1>
        <NewProposal defaultCurrency={settings.defaultCurrency} />
      </div>
      <dl className="mt-6 grid grid-cols-2 border-y border-line lg:grid-cols-[1.35fr_1.35fr_1fr_1fr]">
        <Amounts label="Proposed" amounts={metrics.proposed} note={`${plural(metrics.proposedCount, "proposal")} sent`} />
        <Amounts label="Accepted" amounts={metrics.accepted} note={plural(metrics.acceptedCount, "project")} />
        <Metric label="Acceptance rate" value={metrics.acceptanceRate === null ? "None yet" : `${Math.round(metrics.acceptanceRate * 100)}%`} note={metrics.decidedCount ? `${metrics.acceptedCount} of ${metrics.decidedCount} decided` : "Shown after the first decision"} />
        <Metric label="Awaiting a decision" value={String(metrics.awaitingCount)} note={metrics.awaitingCount ? "Open with clients now" : "Nothing outstanding"} />
      </dl>
      <div className="mt-8 grid gap-x-12 gap-y-12 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <ProposalTable rows={rows} now={now} />
        <section aria-labelledby="activity">
          <h2 id="activity" className="mb-4 font-semibold">Recent activity</h2>
          <ActivityList items={activity} now={now} showProposal />
        </section>
      </div>
    </div>
  );
}

const CELL = "min-w-0 py-4 pr-4 max-lg:odd:pl-0 max-lg:even:border-l max-lg:even:border-line max-lg:even:pl-4 max-lg:nth-[n+3]:border-t max-lg:nth-[n+3]:border-line lg:not-first:border-l lg:not-first:border-line lg:not-first:pl-6";

function Metric({ label, value, note, extra }: { label: string; value: string; note: string; extra?: string }) {
  return (
    <div className={CELL}>
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="mt-1">
        <span className="block truncate text-xl font-semibold tracking-[-0.025em] sm:text-[1.75rem] sm:leading-9" data-testid={`metric-${label.toLowerCase().replaceAll(" ", "-")}`}>{value}</span>
        <span className="block text-sm text-ink-3">{extra ? `${extra}, ${note}` : note}</span>
      </dd>
    </div>
  );
}

/** Currencies are listed side by side and never summed. */
function Amounts({ label, amounts, note }: { label: string; amounts: Metrics["proposed"]; note: string }) {
  const [main, ...others] = amounts;
  const extra = others.filter((a) => a.amountMinor > 0).map((a) => `plus ${formatMoney(a.amountMinor, a.currency)}`).join(", ");
  return <Metric label={label} value={formatMoney(main!.amountMinor, main!.currency)} note={note} extra={extra} />;
}
