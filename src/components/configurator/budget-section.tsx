"use client";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { describeReason } from "@/domain/explain";
import { currencySymbol, formatMoney, parseMoney, toInputValue } from "@/domain/money";
import type { Plan, PlanKey } from "@/domain/optimizer";
import { scheduleSelection } from "@/domain/timeline";
import { cn } from "@/lib/cn";
import { formatDayShort, plural } from "@/lib/dates";
import { Button } from "../ui/button";
import type { Configuration } from "./use-configuration";

export const PLAN_NAME: Record<PlanKey, string> = { essential: "Essential", recommended: "Recommended", maximum: "Maximum" };
const PLAN_ABOUT: Record<PlanKey, string> = {
  essential: "The least the project can be and still work.",
  recommended: "The work that matters most, with about 10% of your budget kept back.",
  maximum: "As much value as the full budget can hold.",
};

export function BudgetSection({ c, readOnly, onAsk }: { c: Configuration; readOnly: boolean; onAsk: (() => void) | null }) {
  const { currency } = c.content;
  const [text, setText] = useState(c.budgetMinor === null ? "" : toInputValue(c.budgetMinor, currency));
  const invalid = text.trim() !== "" && parseMoney(text, currency) === null;
  const plans = c.plans;

  return (
    <section aria-labelledby="budget-heading" className="rounded-lg border border-line-strong bg-surface p-5 @2xl:p-7">
      <div className="flex flex-col gap-4 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div>
          <h2 id="budget-heading" className="text-xl font-semibold">Have a budget in mind?</h2>
          <p className="mt-1 max-w-[46ch] text-ink-2">Enter the most you want to spend. We will work out up to three ways to use it.</p>
        </div>
        <div className="w-full @2xl:w-60">
          <label htmlFor="budget" className="mb-1.5 block text-sm font-medium">Maximum budget</label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-lg text-ink-3">{currencySymbol(currency)}</span>
            <input
              id="budget"
              inputMode="decimal"
              autoComplete="off"
              className={cn("field h-12 text-xl font-semibold", currencySymbol(currency).length > 1 ? "pl-11!" : "pl-9!")}
              value={text}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? "budget-error" : undefined}
              disabled={readOnly}
              onChange={(e) => {
                setText(e.target.value);
                c.setBudget(parseMoney(e.target.value, currency));
              }}
              onBlur={() => {
                const minor = parseMoney(text, currency);
                if (minor !== null) setText(toInputValue(minor, currency));
              }}
            />
          </div>
          {invalid && <p id="budget-error" className="mt-1.5 text-xs text-danger">Enter an amount, such as 500,000.</p>}
        </div>
      </div>

      <div aria-live="polite">
        {plans?.status === "ok" && (
          <motion.div key="plans" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            <ul className={cn("mt-6 grid divide-line border-t border-line max-@2xl:divide-y", plans.plans.length === 3 ? "@2xl:grid-cols-3 @2xl:divide-x" : plans.plans.length === 2 && "@2xl:grid-cols-2 @2xl:divide-x")}>
              {plans.plans.map((plan) => (
                <PlanColumn key={plan.key} c={c} plan={plan} readOnly={readOnly} />
              ))}
            </ul>
            {plans.plans.some((p) => !p.exact) && <p className="mt-3 text-xs text-ink-3">This proposal has a great many combinations. These are the best found, and a slightly better one may exist.</p>}
          </motion.div>
        )}
        {plans?.status === "impossible" && (
          <motion.div key="impossible" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mt-6 border-t border-line pt-5">
            <p className="font-semibold">The smallest version {plans.exact ? "of this project" : "we found"} is {formatMoney(plans.minimumMinor, currency)}.</p>
            <p className="mt-1 max-w-[60ch] text-ink-2">
              That is {formatMoney(plans.shortfallMinor, currency)} above this budget. It covers only the work that is always included. {c.proposal.studio.businessName} may be able to split the project into phases.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={readOnly} onClick={() => c.apply(plans.minimumIds, "Switched to the smallest version.")}>Use the smallest version</Button>
              {onAsk && <Button variant="ghost" onClick={onAsk}>Ask about options</Button>}
            </div>
          </motion.div>
        )}
      </div>
    </section>
  );
}

function PlanColumn({ c, plan, readOnly }: { c: Configuration; plan: Plan; readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  const { content, budgetMinor } = c;
  const money = (n: number) => formatMoney(n, content.currency);
  const schedule = scheduleSelection(content, plan.ids, c.today);
  const active = plan.ids.join() === c.selection.ids.join();
  const left = (budgetMinor ?? 0) - plan.price.totalMinor;
  const chosen = new Set(plan.ids);
  const optional = content.deliverables.filter((d) => !c.locked.has(d.id));
  const lists = [
    { title: "Added", items: optional.filter((d) => chosen.has(d.id)) },
    { title: "Left out", items: optional.filter((d) => !chosen.has(d.id)) },
  ].filter((l) => l.items.length > 0);

  return (
    <li className="flex min-w-0 flex-col py-5 @2xl:px-5 @2xl:pb-0 @2xl:first:pl-0 @2xl:last:pr-0" data-testid={`plan-${plan.key}`}>
      <h3 className="font-semibold">{PLAN_NAME[plan.key]}</h3>
      <p className="mt-0.5 text-sm text-ink-2 @2xl:min-h-[4.5em]">
        {plan.alsoKeys.length > 0 ? `${PLAN_ABOUT[plan.key]} Also the ${plan.alsoKeys.map((k) => PLAN_NAME[k].toLowerCase()).join(" and ")} choice at this budget.` : PLAN_ABOUT[plan.key]}
      </p>
      <p className="mt-3 text-2xl font-semibold tracking-[-0.02em]">{money(plan.price.totalMinor)}</p>
      <p className="mt-1 text-sm text-ink-2">{left > 0 ? `${money(left)} left` : "Uses the full budget"}</p>
      <p className="text-sm text-ink-2">{plan.ids.length} of {plural(content.deliverables.length, "item")}</p>
      <p className="text-sm text-ink-2">Done {formatDayShort(schedule.deliverOn)}</p>
      <Button
        className="mt-4 w-full"
        variant={active ? "secondary" : "primary"}
        disabled={active || readOnly}
        onClick={() => c.apply(plan.ids, `Switched to ${PLAN_NAME[plan.key]}.`)}
      >
        {active ? "In use" : `Use ${PLAN_NAME[plan.key]}`}
      </Button>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 inline-flex min-h-8 items-center justify-center gap-1 rounded-sm text-sm font-medium text-ink-2 hover:text-ink">
        Why these items?
        <span className="sr-only"> ({PLAN_NAME[plan.key]})</span>
        <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            {lists.map(({ title, items }) => (
              <div key={title} className="pt-3 text-sm">
                <h4 className="font-semibold">{title}</h4>
                <ul className="mt-1.5 space-y-2">
                  {items.map((d) => (
                    <li key={d.id}>
                      <span className="block leading-snug">{d.title}</span>
                      <span className="block text-xs text-ink-3">{describeReason(content, plan.reasons[d.id]!, content.currency)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}
