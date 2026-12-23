import type { Discount, Milestone, Scope } from "./schema";

const FULL = 10_000;

/** `amount × bp / 10000`, rounded half up. BigInt keeps the product exact at any size we allow. */
export function shareOf(amountMinor: number, bp: number): number {
  return Number((BigInt(amountMinor) * BigInt(bp) + BigInt(FULL / 2)) / BigInt(FULL));
}

export interface AppliedDiscount {
  id: string;
  label: string;
  amountMinor: number;
}

export interface Price {
  subtotalMinor: number;
  discounts: AppliedDiscount[];
  totalMinor: number;
}

/**
 * Discounts apply in listed order, each to what the previous one left. A discount can
 * never exceed the running total, so the result is never negative. The total never
 * falls when the subtotal rises, which the budget search relies on.
 */
export function applyDiscounts(subtotalMinor: number, discounts: readonly Discount[]): Price {
  let running = subtotalMinor;
  const applied: AppliedDiscount[] = [];
  for (const discount of discounts) {
    const wanted = discount.type === "fixed" ? discount.amountMinor : shareOf(running, discount.percentBp);
    const amountMinor = Math.min(running, wanted);
    running -= amountMinor;
    applied.push({ id: discount.id, label: discount.label, amountMinor });
  }
  return { subtotalMinor, discounts: applied, totalMinor: running };
}

export function subtotalOf(scope: Pick<Scope, "deliverables">, selected: ReadonlySet<string>): number {
  let sum = 0;
  for (const item of scope.deliverables) if (selected.has(item.id)) sum += item.priceMinor;
  return sum;
}

export function priceSelection(scope: Pick<Scope, "deliverables" | "discounts">, selected: Iterable<string>): Price {
  return applyDiscounts(subtotalOf(scope, new Set(selected)), scope.discounts);
}

/** The largest subtotal whose discounted total still fits `budgetMinor`, up to `ceiling`. */
export function maxSubtotalWithin(budgetMinor: number, discounts: readonly Discount[], ceiling: number): number {
  if (applyDiscounts(ceiling, discounts).totalMinor <= budgetMinor) return ceiling;
  let low = 0;
  let high = ceiling;
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (applyDiscounts(mid, discounts).totalMinor <= budgetMinor) low = mid;
    else high = mid - 1;
  }
  return low;
}

export interface Payment {
  milestone: Milestone;
  amountMinor: number;
}

/**
 * Splits a total across milestones in schedule order. Rounding is applied to the
 * cumulative amount, so payments are never negative and always sum to the total
 * exactly when the shares add up to 100%.
 */
export function splitPayments(totalMinor: number, milestones: readonly Milestone[]): Payment[] {
  const ordered = [...milestones].sort((a, b) => a.progressBp - b.progressBp);
  let cumulativeBp = 0;
  let paid = 0;
  return ordered.map((milestone) => {
    cumulativeBp += milestone.shareBp;
    const target = shareOf(totalMinor, cumulativeBp);
    const amountMinor = target - paid;
    paid = target;
    return { milestone, amountMinor };
  });
}
