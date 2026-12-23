"use client";
import { Columns3, Bookmark, MessageSquare, Printer } from "lucide-react";
import { formatMoney } from "@/domain/money";
import { applyDiscounts } from "@/domain/pricing";
import { formatDay, formatDayShort, plural } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { AnimatedMoney } from "../ui/animated-money";
import { Button, buttonClass } from "../ui/button";
import type { Configuration } from "./use-configuration";

/** Steps from the brand accent toward paper, one per category. */
export const shade = (index: number, count: number) =>
  `color-mix(in oklab, var(--accent) ${Math.round(100 - (index * 74) / Math.max(1, count - 1))}%, #cfc9bb)`;

/**
 * The project as a strip: one block per selected deliverable, as wide as its price.
 * The empty remainder is scope not taken, and the marker is the client's budget.
 */
export function ScopeBar({ c }: { c: Configuration }) {
  const { content, selected, quote } = c;
  const everything = applyDiscounts(content.deliverables.reduce((s, d) => s + d.priceMinor, 0), content.discounts).totalMinor;
  const scale = Math.max(everything, c.budgetMinor && c.budgetMinor < everything * 1.6 ? c.budgetMinor : 0, 1);
  // Blocks are drawn at list price, then scaled so the strip ends at the discounted total.
  const factor = quote.price.subtotalMinor > 0 ? quote.price.totalMinor / quote.price.subtotalMinor / scale : 0;
  const marker = c.budgetMinor !== null && c.budgetMinor <= scale ? c.budgetMinor / scale : null;
  return (
    <div className="relative" aria-hidden="true">
      <div className="flex h-3 overflow-hidden rounded-[4px] bg-sunken">
        {content.categories.flatMap((category, i) =>
          content.deliverables
            .filter((d) => d.categoryId === category.id)
            .map((d) => (
              <span
                key={d.id}
                title={d.title}
                className="h-full shrink-0 border-r border-surface transition-[width,border-width] duration-300 ease-out"
                style={{
                  width: selected.has(d.id) ? `${d.priceMinor * factor * 100}%` : 0,
                  borderRightWidth: selected.has(d.id) && d.priceMinor > 0 ? 1 : 0,
                  background: shade(i, content.categories.length),
                }}
              />
            )),
        )}
      </div>
      {marker !== null && (
        <span className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-ink transition-[left] duration-300 ease-out" style={{ left: `${marker * 100}%` }} />
      )}
    </div>
  );
}

export function BudgetLine({ c, className }: { c: Configuration; className?: string }) {
  if (c.budgetMinor === null) return null;
  const left = c.budgetMinor - c.quote.price.totalMinor;
  return (
    <p className={cn("text-sm font-medium", left < 0 ? "text-caution" : "text-positive", className)}>
      {left < 0 ? `${formatMoney(-left, c.content.currency)} over your budget` : left === 0 ? "Exactly your budget" : `${formatMoney(left, c.content.currency)} left in your budget`}
    </p>
  );
}

export function Summary({ c, actions, printHref }: { c: Configuration; printHref: string | null; actions: { canDecide: boolean; accept: () => void; decline: () => void; send: () => void; compare: () => void } }) {
  const { content, quote, selected } = c;
  const money = (n: number) => formatMoney(n, content.currency);
  const byCategory = content.categories
    .map((category, i) => ({
      category,
      color: shade(i, content.categories.length),
      amount: content.deliverables.reduce((s, d) => s + (d.categoryId === category.id && selected.has(d.id) ? d.priceMinor : 0), 0),
    }))
    .filter((x) => x.amount > 0);

  return (
    <div>
      <p className="text-sm text-ink-2">Your configuration</p>
      <p className="mt-0.5 text-[2.375rem] leading-none font-semibold tracking-[-0.025em]" data-testid="total">
        <AnimatedMoney minor={quote.price.totalMinor} currency={content.currency} />
      </p>
      <BudgetLine c={c} className="mt-2" />
      <div className="mt-4">
        <ScopeBar c={c} />
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        {byCategory.map(({ category, color, amount }) => (
          <div key={category.id} className="flex items-baseline gap-2">
            <dt className="flex min-w-0 flex-1 items-baseline gap-2 text-ink-2">
              <span aria-hidden="true" className="size-2 shrink-0 translate-y-[-1px] rounded-[2px]" style={{ background: color }} />
              <span className="truncate">{category.name}</span>
            </dt>
            <dd>{money(amount)}</dd>
          </div>
        ))}
        {quote.price.discounts.map((d) => (
          <div key={d.id} className="flex items-baseline gap-2 text-positive">
            <dt className="min-w-0 flex-1 truncate pl-4">{d.label}</dt>
            <dd>−{money(d.amountMinor)}</dd>
          </div>
        ))}
      </dl>

      <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">Estimated delivery</dt>
          <dd className="font-medium" data-testid="delivery">{formatDay(quote.schedule.deliverOn)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">Working time</dt>
          <dd>{plural(quote.schedule.workingDays, "day")} from {formatDayShort(quote.schedule.startOn)}</dd>
        </div>
        {quote.payments[0] && (
          <div className="flex justify-between gap-4">
            <dt className="text-ink-2">First payment</dt>
            <dd>{money(quote.payments[0].amountMinor)}</dd>
          </div>
        )}
      </dl>

      {actions.canDecide && (
        <Button variant="accent" size="lg" className="mt-5 w-full" onClick={actions.accept}>
          Review and accept
        </Button>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button onClick={actions.compare}><Columns3 /> Compare</Button>
        <Button onClick={c.save}><Bookmark /> Save option</Button>
      </div>
      {actions.canDecide && (
        <Button className="mt-2 w-full" onClick={actions.send}><MessageSquare /> Send to {c.proposal.studio.businessName}</Button>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        {printHref ? (
          <a href={printHref} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm", "-ml-2.5")}><Printer /> Save as PDF</a>
        ) : <span />}
        {actions.canDecide && <Button variant="ghost" size="sm" className="-mr-2.5" onClick={actions.decline}>Decline</Button>}
      </div>
    </div>
  );
}
