import { formatMoney } from "@/domain/money";
import type { Studio } from "@/domain/schema";
import { formatDay, formatMoment, plural } from "@/lib/dates";
import type { AcceptanceSnapshot } from "@/server/records";
import type { PublicContent } from "@/server/views";
import { StudioMark } from "./studio-mark";

/** The configuration as a table of record. Reads only the snapshot, so it never drifts. */
export function ConfigurationRecordTable({ snapshot, content }: { snapshot: AcceptanceSnapshot; content?: PublicContent }) {
  const money = (n: number) => formatMoney(n, snapshot.currency);
  const categories = [...new Set(snapshot.lines.map((l) => l.category))];
  const summaries = new Map(content?.deliverables.map((d) => [d.id, d.summary]));
  return (
    <div className="space-y-8">
      <table className="w-full border-collapse text-left">
        <thead className="sr-only"><tr><th>Item</th><th>Price</th></tr></thead>
        {categories.map((category) => (
          <tbody key={category}>
            <tr className="break-after-avoid"><th colSpan={2} scope="colgroup" className="border-b border-line-strong pt-6 pb-2 font-semibold">{category}</th></tr>
            {snapshot.lines.filter((l) => l.category === category).map((line) => (
              <tr key={line.id} className="break-inside-avoid border-b border-line align-top">
                <td className="py-2.5 pr-6">
                  {line.title}
                  {summaries.get(line.id) && <span className="block text-sm text-ink-3">{summaries.get(line.id)}</span>}
                </td>
                <td className="py-2.5 text-right whitespace-nowrap">{money(line.priceMinor)}</td>
              </tr>
            ))}
          </tbody>
        ))}
        {/* A real footer group would repeat the total on every printed page. */}
        <tfoot className="table-row-group break-inside-avoid">
          {snapshot.discounts.length > 0 && (
            <tr><td className="pt-4 pr-6 text-right text-ink-2">Subtotal</td><td className="pt-4 text-right">{money(snapshot.subtotalMinor)}</td></tr>
          )}
          {snapshot.discounts.map((d) => (
            <tr key={d.label}><td className="pt-1.5 pr-6 text-right text-ink-2">{d.label}</td><td className="pt-1.5 text-right">−{money(d.amountMinor)}</td></tr>
          ))}
          <tr className="text-lg font-semibold"><td className="pt-3 pr-6 text-right">Total</td><td className="pt-3 text-right" data-testid="record-total">{money(snapshot.totalMinor)}</td></tr>
        </tfoot>
      </table>

      <section className="break-inside-avoid">
        <h3 className="font-semibold">Schedule and payments</h3>
        <p className="mt-1 text-ink-2">
          Starts {formatDay(snapshot.startOn)}. Estimated delivery {formatDay(snapshot.deliverOn)}, after {plural(snapshot.workingDays, "working day")}.
        </p>
        <PaymentTable payments={snapshot.payments} currency={snapshot.currency} />
      </section>
    </div>
  );
}

export function PaymentTable({ payments, currency }: { payments: AcceptanceSnapshot["payments"]; currency: AcceptanceSnapshot["currency"] }) {
  return (
    <ol className="mt-4 border-t border-line">
      {payments.map((p, i) => (
        <li key={i} className="flex break-inside-avoid flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 border-b border-line py-3">
          <span className="min-w-0 flex-1 basis-56">
            <span className="font-medium">{p.title}</span>
            <span className="ml-2 text-sm text-ink-3">{p.shareBp / 100}%</span>
            {p.description && <span className="block text-sm text-ink-2">{p.description}</span>}
          </span>
          <span className="text-right">
            <span className="block font-medium">{formatMoney(p.amountMinor, currency)}</span>
            <span className="text-sm text-ink-3">about {formatDay(p.dueOn)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Prose({ children }: { children: string }) {
  return <p className="max-w-[66ch] whitespace-pre-line text-ink-2">{children}</p>;
}

/** The full proposal on paper: used for printing and PDF, by both sides. */
export function ProposalDocument({
  studio,
  content,
  snapshot,
  versionNumber,
  acceptance,
}: {
  studio: Studio;
  content: PublicContent;
  snapshot: AcceptanceSnapshot;
  versionNumber: number;
  acceptance: { id: string; clientName: string; acceptedAt: string } | null;
}) {
  return (
    <article className="text-ink">
      <header className="flex items-start justify-between gap-6 border-b border-line-strong pb-5">
        <StudioMark studio={studio} />
        <address className="text-right text-sm text-ink-2 not-italic">
          {studio.ownerName}<br />
          {studio.email && <>{studio.email}<br /></>}
          {studio.location}
        </address>
      </header>
      <p className="mt-9 text-ink-2">
        {acceptance ? "Accepted configuration" : "Proposal"} for {[content.client.name, content.client.company].filter(Boolean).join(", ")}
      </p>
      <h1 className="display mt-2 text-4xl">{content.title}</h1>
      <p className="mt-2 text-sm text-ink-3">
        {versionNumber > 0 ? `Version ${versionNumber}` : "Draft"}
        {content.expiresOn && !acceptance && `, valid until ${formatDay(content.expiresOn)}`}
      </p>
      {acceptance && (
        <section className="mt-6 break-inside-avoid rounded-lg border border-positive/40 bg-positive/5 px-5 py-4" data-testid="acceptance-record">
          <p className="font-semibold text-positive">Accepted by {acceptance.clientName}</p>
          <p className="mt-0.5 text-sm text-ink-2">{formatMoment(acceptance.acceptedAt, studio.timezone)}</p>
          <p className="mt-2 text-xs text-ink-3">Reference {acceptance.id}. Recorded as a confirmation in ScopeSwap, not a certified electronic signature.</p>
        </section>
      )}
      {content.intro && <p className="mt-7 max-w-[60ch] text-lg whitespace-pre-line">{content.intro}</p>}
      {content.description && <div className="mt-5"><Prose>{content.description}</Prose></div>}
      <h2 className="mt-9 text-xl font-semibold">{acceptance ? "What was agreed" : "Selected scope"}</h2>
      <ConfigurationRecordTable snapshot={snapshot} content={content} />
      {content.paymentTerms && (
        <section className="mt-8 break-inside-avoid"><h3 className="font-semibold">Payment terms</h3><div className="mt-1"><Prose>{content.paymentTerms}</Prose></div></section>
      )}
      {content.notes && (
        <section className="mt-6 break-inside-avoid"><h3 className="font-semibold">Notes</h3><div className="mt-1"><Prose>{content.notes}</Prose></div></section>
      )}
    </article>
  );
}
