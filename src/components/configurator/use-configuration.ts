"use client";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { describeBlocked, describeChanges } from "@/domain/explain";
import { planForBudget } from "@/domain/optimizer";
import { quote } from "@/domain/quote";
import type { Deliverable } from "@/domain/schema";
import { canonical, lockedIds, suggestedSelection, toggle, validateSelection, type Selection } from "@/domain/selection";
import { useToast } from "@/components/ui/toast";
import type { PublicProposal } from "@/server/views";

export interface SavedOption {
  id: string;
  name: string;
  ids: string[];
}
interface Stored {
  selection: Selection;
  saved: SavedOption[];
  budgetMinor: number | null;
}

const storageKey = (versionId: string) => `scopeswap:${versionId}`;

/** Restores what this client chose last time, ignoring anything that no longer fits the version. */
export function loadStored(proposal: PublicProposal): Stored | null {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(proposal.versionId)) ?? "null") as Stored | null;
    if (!data) return null;
    const valid = (ids: string[]) => validateSelection(proposal.content, ids).length === 0;
    if (!valid(data.selection.ids)) return null;
    return {
      selection: { ids: canonical(proposal.content, data.selection.ids), auto: canonical(proposal.content, data.selection.auto) },
      saved: data.saved.filter((s) => valid(s.ids)).slice(0, 4),
      budgetMinor: Number.isSafeInteger(data.budgetMinor) ? data.budgetMinor : null,
    };
  } catch {
    return null;
  }
}

/** What clicking an item would do to the whole project, including knock-on changes. */
export type Effect =
  | { ok: true; totalDelta: number; daysDelta: number; bringsPrice: number }
  | { ok: false; reason: string };

export function useConfiguration(proposal: PublicProposal, stored: Stored | null, persist: boolean) {
  const { content, today } = proposal;
  const toast = useToast();
  const suggested = useMemo(() => suggestedSelection(content), [content]);
  const locked = useMemo(() => lockedIds(content), [content]);
  const [chosen, setChosen] = useState<Selection>(stored?.selection ?? suggested);
  const [saved, setSaved] = useState<SavedOption[]>(stored?.saved ?? []);
  const [budgetMinor, setBudget] = useState<number | null>(stored?.budgetMinor ?? null);

  // In the builder's live preview the content changes underneath, so check before trusting it.
  const selection = useMemo(
    () => (chosen === suggested || validateSelection(content, chosen.ids).length === 0 ? chosen : suggested),
    [content, chosen, suggested],
  );
  const current = useMemo(() => quote(content, selection.ids, today), [content, selection, today]);

  useEffect(() => {
    if (!persist) return;
    try {
      localStorage.setItem(storageKey(proposal.versionId), JSON.stringify({ selection, saved, budgetMinor } satisfies Stored));
    } catch {
      // Private browsing can refuse storage. The page still works, it just will not remember.
    }
  }, [persist, proposal.versionId, selection, saved, budgetMinor]);

  const settled = useDeferredValue(selection);
  const effects = useMemo(() => {
    const now = quote(content, settled.ids, today);
    const result = new Map<string, Effect>();
    for (const item of content.deliverables) {
      if (locked.has(item.id)) continue;
      const next = toggle(content, settled, item.id);
      if (!next.ok) {
        result.set(item.id, { ok: false, reason: describeBlocked(content, next.blocked) });
        continue;
      }
      const after = quote(content, next.selection.ids, today);
      const brought = next.changes.filter((c) => c.action === "added" && c.id !== item.id).map((c) => c.id);
      result.set(item.id, {
        ok: true,
        totalDelta: after.price.totalMinor - now.price.totalMinor,
        daysDelta: after.schedule.workingDays - now.schedule.workingDays,
        bringsPrice: content.deliverables.reduce((sum, d) => sum + (brought.includes(d.id) ? d.priceMinor : 0), 0),
      });
    }
    return result;
  }, [content, settled, locked, today]);

  const apply = useCallback(
    (ids: string[], message: string) => {
      const before = selection;
      setChosen({ ids: canonical(content, ids), auto: [] });
      toast(message, { action: { label: "Undo", run: () => setChosen(before) } });
    },
    [content, selection, toast],
  );

  const flip = useCallback(
    (id: string) => {
      const before = selection;
      const result = toggle(content, selection, id);
      if (!result.ok) {
        toast(describeBlocked(content, result.blocked));
        return;
      }
      setChosen(result.selection);
      if (result.changes.length > 1) {
        toast(describeChanges(content, result.changes), { action: { label: "Undo", run: () => setChosen(before) } });
      }
    },
    [content, selection, toast],
  );

  const deferredBudget = useDeferredValue(budgetMinor);
  const plans = useMemo(() => (deferredBudget === null ? null : planForBudget(content, deferredBudget)), [content, deferredBudget]);

  const save = useCallback(() => {
    if (saved.some((s) => s.ids.join() === selection.ids.join())) return toast("This selection is already saved.");
    if (saved.length >= 4) return toast("You can save up to four options. Remove one in Compare first.");
    const letter = ["A", "B", "C", "D"].find((l) => !saved.some((s) => s.name === `Option ${l}`))!;
    setSaved([...saved, { id: letter, name: `Option ${letter}`, ids: selection.ids }]);
    toast(`Saved as Option ${letter}. Open Compare to see it beside others.`);
  }, [saved, selection, toast]);

  return {
    proposal,
    content,
    today,
    selection,
    selected: useMemo(() => new Set(selection.ids), [selection]),
    suggested,
    locked,
    quote: current,
    effects,
    flip,
    apply,
    plans,
    budgetMinor,
    setBudget,
    saved,
    save,
    removeSaved: (id: string) => setSaved(saved.filter((s) => s.id !== id)),
  };
}
export type Configuration = ReturnType<typeof useConfiguration>;

export const selectedCount = (c: Pick<Configuration, "selection" | "content">) => `${c.selection.ids.length} of ${c.content.deliverables.length}`;
export const nameOf = (items: readonly Deliverable[], id: string) => items.find((d) => d.id === id)?.title ?? "";
