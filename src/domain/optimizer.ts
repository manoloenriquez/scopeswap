import { closure, dependents } from "./graph";
import { maxSubtotalWithin, priceSelection, type Price } from "./pricing";
import type { Deliverable, Impact, Scope } from "./schema";
import { canonical, completeSelection, findConflict, lockedIds, modelOf } from "./selection";

/**
 * Budget optimizer.
 *
 * Choosing optional work under a budget is a knapsack problem with prerequisites and
 * exclusive choices. The search is an exact branch and bound: each step either takes an
 * item with everything it needs, or rules it out along with everything that needs it.
 * A branch is abandoned when even a perfect fractional fill could not beat the best
 * selection found. Input order breaks ties, so the same proposal always gives the same answer.
 */

export const IMPACT_VALUE: Record<Impact, number> = { high: 8, medium: 3, low: 1 };

/** Recommended aims to leave this share of the budget unspent. */
export const RESERVE_PERCENT = 10;

const NODE_LIMIT = 150_000;

export type PlanKey = "essential" | "recommended" | "maximum";

export type PlanReason =
  | { code: "required" }
  | { code: "needed_by"; otherId: string }
  | { code: "choice"; groupId: string }
  | { code: "impact"; impact: Impact }
  | { code: "essential_only" }
  | { code: "low_impact" }
  | { code: "conflict"; otherId: string }
  | { code: "over_budget"; overMinor: number }
  | { code: "over_reserve"; overMinor: number }
  | { code: "outranked" };

export interface Plan {
  key: PlanKey;
  /** Other goals that lead to exactly this selection. */
  alsoKeys: PlanKey[];
  ids: string[];
  price: Price;
  /** Why each deliverable is in or out. */
  reasons: Record<string, PlanReason>;
  /** False only if the search hit its limit and returned the best selection so far. */
  exact: boolean;
}

export type BudgetResult =
  | { status: "ok"; plans: Plan[] }
  /** `exact` is false if the minimum is only the smallest version found, not proven smallest. */
  | { status: "impossible"; minimumMinor: number; shortfallMinor: number; minimumIds: string[]; exact: boolean }
  | { status: "invalid" };

export function planForBudget(scope: Scope, budgetMinor: number): BudgetResult {
  const smallest = completeSelection(scope, lockedIds(scope));
  if (smallest.status !== "found") return { status: "invalid" };
  const essential = smallest.ids;

  const minimum = priceSelection(scope, essential).totalMinor;
  if (minimum > budgetMinor) {
    return {
      status: "impossible",
      minimumMinor: minimum,
      shortfallMinor: minimum - budgetMinor,
      minimumIds: canonical(scope, essential),
      exact: smallest.exact,
    };
  }

  const reserve = Math.floor((budgetMinor * (100 - RESERVE_PERCENT)) / 100);
  const recommendedCap = minimum <= reserve ? reserve : budgetMinor;
  const recommended = maximizeValue(scope, essential, recommendedCap, (d) => d.impact !== "low");
  const maximum = maximizeValue(scope, essential, budgetMinor, () => true);

  const drafts: { key: PlanKey; ids: Set<string>; cap: number; exact: boolean }[] = [
    { key: "essential", ids: essential, cap: budgetMinor, exact: smallest.exact },
    { key: "recommended", ...recommended, cap: recommendedCap },
    { key: "maximum", ...maximum, cap: budgetMinor },
  ];

  const plans: Plan[] = [];
  for (const draft of drafts) {
    const ids = canonical(scope, draft.ids);
    const twin = plans.find((p) => p.ids.join() === ids.join());
    if (twin) {
      twin.alsoKeys.push(draft.key);
      continue;
    }
    plans.push({
      key: draft.key,
      alsoKeys: [],
      ids,
      price: priceSelection(scope, ids),
      reasons: explain(scope, draft.key, new Set(ids), draft.cap, budgetMinor),
      exact: draft.exact,
    });
  }
  return { status: "ok", plans };
}

const FREE = 0;
const IN = 1;
const OUT = 2;

function maximizeValue(
  scope: Scope,
  fallback: ReadonlySet<string>,
  capMinor: number,
  eligible: (item: Deliverable) => boolean,
): { ids: Set<string>; exact: boolean } {
  const items = scope.deliverables;
  const count = items.length;
  const { byId } = modelOf(scope);
  const cap = maxSubtotalWithin(capMinor, scope.discounts, items.reduce((sum, d) => sum + d.priceMinor, 0));

  // Work on array positions: this runs in the browser while someone types a budget.
  const position = new Map(items.map((d, i) => [d.id, i]));
  const price = items.map((d) => d.priceMinor);
  const value = items.map((d) => IMPACT_VALUE[d.impact]);
  const needs = items.map((d) => [...closure(byId, [d.id])].map((id) => position.get(id)!));
  const neededBy = items.map((d) => [...dependents(byId, d.id, byId.keys())].map((id) => position.get(id)!));
  const rivals = items.map((d) =>
    d.choiceGroupId
      ? items.flatMap((o, i) => (o.id !== d.id && o.choiceGroupId === d.choiceGroupId ? [i] : []))
      : [],
  );
  const mustFill = scope.choiceGroups
    .filter((g) => g.mode === "exactly_one")
    .map((g) =>
      items
        .flatMap((d, i) => (d.choiceGroupId === g.id ? [i] : []))
        .sort((a, b) => value[b]! - value[a]! || price[a]! - price[b]!),
    );
  // Best value for money first. Prerequisites count toward the bound even when they are not targets.
  const byDensity = items
    .map((_, i) => i)
    .sort((a, b) => value[b]! * price[a]! - value[a]! * price[b]! || price[a]! - price[b]! || a - b);
  const targets = byDensity.filter((i) => eligible(items[i]!));

  let best = new Set(fallback);
  let bestValue = 0;
  for (const id of best) bestValue += value[position.get(id)!]!;
  let nodes = 0;

  const bound = (state: Uint8Array, gained: number, cost: number) => {
    let room = cap - cost;
    let total = gained;
    for (const i of byDensity) {
      if (state[i] !== FREE) continue;
      if (price[i]! <= room) {
        room -= price[i]!;
        total += value[i]!;
      } else {
        return Math.floor(total + (value[i]! * room) / price[i]!);
      }
    }
    return total;
  };

  const visit = (state: Uint8Array, gained: number, cost: number) => {
    if (nodes++ > NODE_LIMIT || bound(state, gained, cost) <= bestValue) return;

    const open = mustFill.find((group) => !group.some((i) => state[i] === IN));
    if (open) {
      for (const i of open) take(state, gained, cost, i);
      return;
    }
    if (gained > bestValue) {
      best = new Set(items.filter((_, i) => state[i] === IN).map((d) => d.id));
      bestValue = gained;
    }
    const i = targets.find((t) => state[t] === FREE);
    if (i === undefined) return;
    take(state, gained, cost, i);
    const without = state.slice();
    without[i] = OUT;
    for (const j of neededBy[i]!) without[j] = OUT;
    visit(without, gained, cost);
  };

  /** Adds an item with its prerequisites, rules out rival choices, and continues from there. */
  const take = (state: Uint8Array, gained: number, cost: number, target: number) => {
    const next = state.slice();
    for (const i of needs[target]!) {
      if (next[i] === IN) continue;
      if (next[i] === OUT) return;
      next[i] = IN;
      gained += value[i]!;
      cost += price[i]!;
      for (const r of rivals[i]!) {
        if (next[r] === IN) return;
        next[r] = OUT;
      }
    }
    if (cost <= cap) visit(next, gained, cost);
  };

  const start = new Uint8Array(count);
  let gained = 0;
  let cost = 0;
  for (const id of lockedIds(scope)) {
    const i = position.get(id)!;
    start[i] = IN;
    gained += value[i]!;
    cost += price[i]!;
  }
  for (let i = 0; i < count; i++) {
    if (start[i] === IN) for (const r of rivals[i]!) if (start[r] !== IN) start[r] = OUT;
  }
  visit(start, gained, cost);
  return { ids: best, exact: nodes <= NODE_LIMIT };
}

function explain(
  scope: Scope,
  key: PlanKey,
  ids: ReadonlySet<string>,
  cap: number,
  budget: number,
): Record<string, PlanReason> {
  const { byId, groups } = modelOf(scope);
  const reasons: Record<string, PlanReason> = {};

  for (const item of scope.deliverables) {
    const group = item.choiceGroupId ? groups.get(item.choiceGroupId) : undefined;
    if (ids.has(item.id)) {
      const parent = scope.deliverables.find((d) => ids.has(d.id) && d.dependsOn.includes(item.id));
      if (item.required) reasons[item.id] = { code: "required" };
      else if (group?.mode === "exactly_one") reasons[item.id] = { code: "choice", groupId: group.id };
      else if (parent && (key === "essential" || item.impact === "low" || parent.required)) {
        reasons[item.id] = { code: "needed_by", otherId: parent.id };
      } else reasons[item.id] = { code: "impact", impact: item.impact };
      continue;
    }

    const withItem = new Set([...ids, ...closure(byId, [item.id])]);
    const conflict = findConflict(scope, withItem);
    if (conflict) {
      const otherId = ids.has(conflict[0]) ? conflict[0] : conflict[1];
      reasons[item.id] = { code: "conflict", otherId };
    } else if (key === "essential") {
      reasons[item.id] = { code: "essential_only" };
    } else if (key === "recommended" && item.impact === "low") {
      reasons[item.id] = { code: "low_impact" };
    } else {
      const total = priceSelection(scope, withItem).totalMinor;
      if (total > budget) reasons[item.id] = { code: "over_budget", overMinor: total - budget };
      else if (total > cap) reasons[item.id] = { code: "over_reserve", overMinor: total - cap };
      else reasons[item.id] = { code: "outranked" };
    }
  }
  return reasons;
}
