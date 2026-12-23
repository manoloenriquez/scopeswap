"use client";
import { Check, Minus, X } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { formatMoney } from "@/domain/money";
import { quote } from "@/domain/quote";
import { cn } from "@/lib/cn";
import { formatDay, plural } from "@/lib/dates";
import { Button, IconButton } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { PLAN_NAME } from "./budget-section";
import type { Configuration } from "./use-configuration";

interface Column {
  key: string;
  names: string[];
  ids: string[];
  savedId?: string;
}

export function CompareDialog({ c, open, onOpenChange, readOnly, style }: { c: Configuration; open: boolean; onOpenChange: (open: boolean) => void; readOnly: boolean; style: CSSProperties }) {
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const { content } = c;
  const money = (n: number) => formatMoney(n, content.currency);

  const columns: Column[] = [];
  const add = (name: string, ids: string[], savedId?: string) => {
    const twin = columns.find((x) => x.ids.join() === ids.join());
    if (twin) {
      twin.names.push(name);
      twin.savedId ??= savedId;
    } else columns.push({ key: name, names: [name], ids, savedId });
  };
  add("Your selection", c.selection.ids);
  for (const s of c.saved) add(s.name, s.ids, s.id);
  add("Studio's suggestion", c.suggested.ids);
  if (c.plans?.status === "ok") for (const p of c.plans.plans) add(PLAN_NAME[p.key], p.ids);

  const quotes = columns.map((x) => quote(content, x.ids, c.today));
  const sets = columns.map((x) => new Set(x.ids));
  const differs = (id: string) => sets.some((s) => s.has(id) !== sets[0]!.has(id));
  const rows = content.categories
    .map((category) => ({ category, items: content.deliverables.filter((d) => d.categoryId === category.id && (!onlyDifferences || differs(d.id))) }))
    .filter((r) => r.items.length > 0);

  const head = "sticky left-0 z-10 bg-surface py-2.5 pr-4 text-left font-normal";
  const cell = "px-3 py-2.5 align-top";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} width="lg" style={style} title="Compare configurations" description={c.plans?.status === "ok" ? "Your selection beside saved options and the plans for your budget." : "Your selection beside saved options. Enter a budget to add plans that fit it."}>
      {columns.length === 1 ? (
        <p className="rounded-lg bg-sunken p-5 text-ink-2">
          There is only one configuration so far, and it matches the studio&rsquo;s suggestion. Change your selection, save an option, or enter a budget to compare.
        </p>
      ) : (
        <>
          <label className="mb-3 inline-flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-(--accent)" checked={onlyDifferences} onChange={(e) => setOnlyDifferences(e.target.checked)} />
            Show only what differs
          </label>
          <div className="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6" tabIndex={0} role="region" aria-label="Comparison table">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-line-strong align-top">
                  <th className={cn(head, "w-[34%] min-w-36")}><span className="sr-only">Item</span></th>
                  {columns.map((x, i) => (
                    <th key={x.key} scope="col" className={cn(cell, "min-w-40 text-left font-normal", i === 0 && "bg-accent-soft")}>
                      <span className="flex items-start justify-between gap-1">
                        <span className="font-semibold">{x.names[0]}</span>
                        {x.savedId && i > 0 && (
                          <IconButton label={`Remove ${x.names[0]}`} className="-mt-1.5 -mr-2 size-7" onClick={() => c.removeSaved(x.savedId!)}><X /></IconButton>
                        )}
                      </span>
                      {x.names.length > 1 && <span className="block text-xs text-ink-3">Same as {x.names.slice(1).join(" and ")}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line">
                  <th scope="row" className={cn(head, "text-ink-2")}>Total</th>
                  {quotes.map((q, i) => {
                    const diff = q.price.totalMinor - quotes[0]!.price.totalMinor;
                    return (
                      <td key={columns[i]!.key} className={cn(cell, i === 0 && "bg-accent-soft")}>
                        <span className="block text-lg font-semibold tracking-[-0.02em]">{money(q.price.totalMinor)}</span>
                        {i > 0 && diff !== 0 && <span className="text-xs text-ink-3">{diff > 0 ? "+" : "−"}{money(Math.abs(diff))}</span>}
                      </td>
                    );
                  })}
                </tr>
                <tr className="border-b border-line">
                  <th scope="row" className={cn(head, "text-ink-2")}>Delivery</th>
                  {quotes.map((q, i) => (
                    <td key={columns[i]!.key} className={cn(cell, i === 0 && "bg-accent-soft")}>
                      {formatDay(q.schedule.deliverOn)}
                      <span className="block text-xs text-ink-3">{plural(q.schedule.workingDays, "working day")}</span>
                    </td>
                  ))}
                </tr>
                {rows.map(({ category, items }) => (
                  <Rows key={category.id} title={category.name} span={columns.length}>
                    {items.map((d) => (
                      <tr key={d.id} className="border-b border-line">
                        <th scope="row" className={head}>{d.title}<span className="block text-xs text-ink-3">{money(d.priceMinor)}</span></th>
                        {sets.map((s, i) => (
                          <td key={columns[i]!.key} className={cn(cell, i === 0 && "bg-accent-soft")}>
                            {s.has(d.id) ? <Check className="size-4 text-accent" strokeWidth={2.5} aria-label="Included" /> : <Minus className="size-4 text-line-strong" aria-label="Not included" />}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Rows>
                ))}
                <tr>
                  <td className={head} />
                  {columns.map((x, i) => (
                    <td key={x.key} className={cn(cell, "pt-3.5", i === 0 && "bg-accent-soft")}>
                      {i > 0 && (
                        <Button size="sm" disabled={readOnly} onClick={() => { c.apply(x.ids, `Switched to ${x.names[0]}.`); onOpenChange(false); }}>
                          Use this<span className="sr-only"> ({x.names[0]})</span>
                        </Button>
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  );
}

function Rows({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <th scope="colgroup" colSpan={span + 1} className="sticky left-0 pt-5 pb-1.5 text-left text-xs font-semibold text-ink-3">{title}</th>
      </tr>
      {children}
    </>
  );
}
