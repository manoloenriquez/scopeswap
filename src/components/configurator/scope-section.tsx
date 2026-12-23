"use client";
import { Check, ChevronDown, Lock } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, useState } from "react";
import { formatMoney } from "@/domain/money";
import type { ChoiceGroup, Deliverable } from "@/domain/schema";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/dates";
import { nameOf, type Configuration } from "./use-configuration";

export function ScopeSection({ c, readOnly }: { c: Configuration; readOnly: boolean }) {
  const { content } = c;
  const groups = new Map(content.choiceGroups.map((g) => [g.id, g]));
  // A group is shown once, where its first option sits, even if options span categories.
  const home = new Map<string, string>();
  for (const d of content.deliverables) if (d.choiceGroupId && groups.has(d.choiceGroupId) && !home.has(d.choiceGroupId)) home.set(d.choiceGroupId, d.categoryId);

  return (
    <div className="space-y-14">
      {content.categories.map((category) => {
        // Runs of plain items with each choice placed where its first option sits, so reading order matches the studio's.
        const blocks: (ChoiceGroup | Deliverable[])[] = [];
        const placed = new Set<string>();
        for (const d of content.deliverables) {
          if (d.categoryId !== category.id) continue;
          const group = d.choiceGroupId ? groups.get(d.choiceGroupId) : undefined;
          const last = blocks.at(-1);
          if (group) {
            if (home.get(group.id) === category.id && !placed.has(group.id)) blocks.push(group);
            placed.add(group.id);
          } else if (Array.isArray(last)) last.push(d);
          else blocks.push([d]);
        }
        if (blocks.length === 0) return null;
        return (
          <section key={category.id} aria-labelledby={`cat-${category.id}`}>
            <h3 id={`cat-${category.id}`} className="text-xl font-semibold">{category.name}</h3>
            {category.description && <p className="mt-1 max-w-[60ch] text-ink-2">{category.description}</p>}
            {blocks.map((block) =>
              Array.isArray(block) ? (
                <ul key={block[0]!.id} className="mt-5 border-t border-line">
                  {block.map((item) => (
                    <ScopeRow key={item.id} c={c} item={item} readOnly={readOnly} />
                  ))}
                </ul>
              ) : (
                <Choice key={block.id} c={c} group={block} readOnly={readOnly} />
              ),
            )}
          </section>
        );
      })}
    </div>
  );
}

function Box({ checked, round }: { checked: boolean; round?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-[1.375rem] shrink-0 items-center justify-center border-[1.5px] transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
        round ? "rounded-full" : "rounded-[6px]",
        checked ? "border-accent bg-accent text-white" : "border-control bg-surface group-hover:border-ink",
      )}
    >
      <motion.span initial={false} animate={{ scale: checked ? 1 : 0.4, opacity: checked ? 1 : 0 }} transition={{ type: "spring", duration: 0.28, bounce: 0.3 }}>
        <Check className="size-3.5" strokeWidth={3} />
      </motion.span>
    </span>
  );
}

function ScopeRow({ c, item, readOnly }: { c: Configuration; item: Deliverable; readOnly: boolean }) {
  const inputId = useId();
  const { content, selected } = c;
  const locked = c.locked.has(item.id);
  const checked = selected.has(item.id);
  const effect = c.effects.get(item.id);
  const blocked = effect && !effect.ok ? effect.reason : null;
  const holder = locked && !item.required ? content.deliverables.find((d) => c.locked.has(d.id) && d.dependsOn.includes(item.id)) : null;

  return (
    <li className="border-b border-line" data-testid={`item-${item.id}`} data-selected={checked}>
      <div className="group flex gap-3.5 py-4 @2xl:gap-4">
        <div className="relative pt-px">
          {locked ? (
            <span className="flex size-[1.375rem] items-center justify-center rounded-[6px] bg-sunken text-ink-3" title="Always included">
              <Lock className="size-3" strokeWidth={2.5} aria-hidden="true" />
            </span>
          ) : (
            <>
              <input
                id={inputId}
                type="checkbox"
                className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                checked={checked}
                disabled={readOnly || blocked !== null}
                aria-describedby={`${inputId}-note`}
                onChange={() => c.flip(item.id)}
              />
              <Box checked={checked} />
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-x-6 @lg:flex-row">
            <label htmlFor={locked ? undefined : inputId} className={cn("min-w-0 flex-1", (locked || readOnly || blocked) && "cursor-default")}>
              <span className="text-[1.0625rem] leading-snug font-semibold tracking-[-0.012em]">{item.title}</span>
              {item.impact === "high" && !locked && <span className="ml-2 text-xs font-medium whitespace-nowrap text-accent">High impact</span>}
              <span className="mt-0.5 block text-ink-2">{item.summary}</span>
            </label>
            <Price c={c} item={item} className="mt-1.5 @lg:mt-0 @lg:text-right" />
          </div>
          <div id={`${inputId}-note`}>
            {locked ? (
              <p className={holder ? "mt-1.5 text-sm text-ink-3" : "sr-only"}>{holder ? `Always included, because ${holder.title} needs it.` : "Always included."}</p>
            ) : (
              <Links c={c} item={item} blocked={blocked} />
            )}
          </div>
          <Details item={item} />
        </div>
      </div>
    </li>
  );
}

function Price({ c, item, className }: { c: Configuration; item: Deliverable; className?: string }) {
  const effect = c.effects.get(item.id);
  const checked = c.selected.has(item.id);
  const money = (n: number) => formatMoney(n, c.content.currency);
  const days = effect?.ok ? Math.abs(effect.daysDelta) : 0;
  const sign = effect?.ok && effect.daysDelta < 0 ? "−" : "+";
  return (
    <p className={cn("flex shrink-0 items-baseline gap-2 @lg:block", className)}>
      <span className="font-medium">{item.priceMinor === 0 ? "No extra cost" : money(item.priceMinor)}</span>
      {effect?.ok && days > 0 && (
        <span className="text-sm text-ink-3 @lg:block">{checked ? `${plural(days, "day")}` : `${sign}${plural(days, "day")}`}</span>
      )}
    </p>
  );
}

/** Says what an item needs and what relies on it, in the client's terms. */
function Links({ c, item, blocked }: { c: Configuration; item: Deliverable; blocked: string | null }) {
  const { content, selected } = c;
  const checked = selected.has(item.id);
  const money = (n: number) => formatMoney(n, content.currency);
  const missing = item.dependsOn.filter((id) => !selected.has(id));
  const reliant = checked ? content.deliverables.filter((d) => selected.has(d.id) && d.dependsOn.includes(item.id)) : [];
  const effect = c.effects.get(item.id);
  const lines: string[] = [];
  if (blocked) lines.push(blocked);
  else if (missing.length > 0) {
    const names = missing.map((id) => nameOf(content.deliverables, id)).join(" and ");
    lines.push(`Needs ${names}${effect?.ok && effect.bringsPrice > 0 ? `, which adds ${money(effect.bringsPrice)}` : ""}.`);
  }
  if (reliant.length > 0) lines.push(`${c.selection.auto.includes(item.id) ? "Added because" : "Needed by"} ${reliant.map((d) => d.title).join(" and ")}${c.selection.auto.includes(item.id) ? (reliant.length > 1 ? " need it" : " needs it") : ""}.`);
  if (lines.length === 0) return null;
  return <p className="mt-1.5 text-sm text-ink-3">{lines.join(" ")}</p>;
}

function Details({ item }: { item: Deliverable }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!item.details.trim()) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="-ml-1 mt-1 inline-flex min-h-7 items-center gap-1 rounded-sm px-1 text-sm font-medium text-ink-2 hover:text-ink"
      >
        {open ? "Hide details" : "Details"}
        <span className="sr-only"> for {item.title}</span>
        <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div id={id}>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
              <p className="max-w-[62ch] pt-1 pb-1 whitespace-pre-line text-ink-2">{item.details}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Choice({ c, group, readOnly }: { c: Configuration; group: ChoiceGroup; readOnly: boolean }) {
  const { content, selected } = c;
  const options = content.deliverables.filter((d) => d.choiceGroupId === group.id);
  const chosen = options.find((d) => selected.has(d.id));
  const lockedOption = options.find((d) => c.locked.has(d.id));
  const optional = group.mode === "at_most_one" && !lockedOption;
  return (
    <fieldset className="mt-7 min-w-0" data-testid={`group-${group.id}`}>
      <legend className="text-[1.0625rem] font-semibold tracking-[-0.012em]">{group.name}</legend>
      {group.description && <p className="mt-0.5 text-ink-2">{group.description}</p>}
      <div className="mt-3 grid gap-2.5 @2xl:grid-cols-2">
        {options.map((item) => {
          const effect = c.effects.get(item.id);
          const checked = selected.has(item.id);
          const blocked = !checked && effect && !effect.ok ? effect.reason : null;
          return (
            <div
              key={item.id}
              data-testid={`item-${item.id}`}
              data-selected={checked}
              className={cn(
                "group relative rounded-lg border bg-surface p-4 transition-[border-color,box-shadow] duration-150",
                checked ? "border-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-line-strong hover:border-control",
              )}
            >
              <label className="flex gap-3">
                <input
                  type="radio"
                  name={`group-${group.id}`}
                  className="peer sr-only"
                  checked={checked}
                  disabled={readOnly || blocked !== null || Boolean(lockedOption)}
                  onChange={() => c.flip(item.id)}
                />
                <Box checked={checked} round />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3">
                    <span className="font-semibold">{item.title}</span>
                    <span className="font-medium">{formatMoney(item.priceMinor, content.currency)}</span>
                  </span>
                  <span className="mt-0.5 block text-sm text-ink-2">{item.summary}</span>
                </span>
              </label>
              <div className="pl-[2.125rem]">
                <Links c={c} item={item} blocked={blocked} />
                <Details item={item} />
              </div>
            </div>
          );
        })}
        {optional && (
          <label className={cn("group flex items-center gap-3 rounded-lg border bg-surface p-4 transition-[border-color,box-shadow] duration-150", chosen ? "border-line-strong hover:border-control" : "border-accent shadow-[inset_0_0_0_1px_var(--accent)]")}>
            <input type="radio" name={`group-${group.id}`} className="peer sr-only" checked={!chosen} disabled={readOnly} onChange={() => chosen && c.flip(chosen.id)} />
            <Box checked={!chosen} round />
            <span className="font-semibold">None of these</span>
          </label>
        )}
      </div>
    </fieldset>
  );
}
