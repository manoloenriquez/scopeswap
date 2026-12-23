import { describe, expect, it } from "vitest";
import { describeReason } from "@/domain/explain";
import { IMPACT_VALUE, planForBudget } from "@/domain/optimizer";
import { priceSelection } from "@/domain/pricing";
import type { ProposalContent } from "@/domain/schema";
import { validateSelection } from "@/domain/selection";
import { content, fixed, group, item, percent, random, randomScope } from "./fixtures";

/** Checks every subset. Slow and obvious, which is what makes it a fair judge. */
function bruteForce(c: ProposalContent, budget: number) {
  const n = c.deliverables.length;
  let best = -1;
  let cheapest = Infinity;
  for (let mask = 0; mask < 1 << n; mask++) {
    const ids = c.deliverables.filter((_, i) => mask & (1 << i)).map((d) => d.id);
    if (validateSelection(c, ids).length) continue;
    const total = priceSelection(c, ids).totalMinor;
    cheapest = Math.min(cheapest, total);
    if (total > budget) continue;
    const value = c.deliverables.filter((d) => ids.includes(d.id)).reduce((s, d) => s + IMPACT_VALUE[d.impact], 0);
    best = Math.max(best, value);
  }
  return { best, cheapest };
}
const valueOf = (c: ProposalContent, ids: string[]) =>
  c.deliverables.filter((d) => ids.includes(d.id)).reduce((s, d) => s + IMPACT_VALUE[d.impact], 0);

const site = content({
  choiceGroups: [group("cms", "exactly_one")],
  deliverables: [
    item("design", { required: true, priceMinor: 500 }),
    item("simple", { choiceGroupId: "cms", priceMinor: 100, impact: "low" }),
    item("rich", { choiceGroupId: "cms", priceMinor: 300, impact: "high" }),
    item("search", { priceMinor: 200, impact: "high", dependsOn: ["index"] }),
    item("index", { priceMinor: 100, impact: "low" }),
    item("blog", { priceMinor: 150, impact: "medium" }),
    item("confetti", { priceMinor: 50, impact: "low" }),
  ],
});

describe("budget optimizer", () => {
  it("offers three distinct valid plans within budget", () => {
    const result = planForBudget(site, 1400);
    if (result.status !== "ok") throw new Error(result.status);
    expect(result.plans.map((p) => p.key)).toEqual(["essential", "recommended", "maximum"]);
    const [essential, recommended, maximum] = result.plans;
    expect(essential!.ids).toEqual(["design", "simple"]);
    expect(recommended!.ids).toEqual(["design", "rich", "search", "index", "blog"]);
    expect(maximum!.ids).toEqual(["design", "rich", "search", "index", "blog", "confetti"]);
    for (const p of result.plans) {
      expect(validateSelection(site, p.ids)).toEqual([]);
      expect(p.price.totalMinor).toBeLessThanOrEqual(1400);
    }
  });

  it("explains every item, in or out", () => {
    const result = planForBudget(site, 1100);
    if (result.status !== "ok") throw new Error(result.status);
    for (const plan of result.plans) {
      expect(Object.keys(plan.reasons)).toHaveLength(site.deliverables.length);
      for (const r of Object.values(plan.reasons)) expect(describeReason(site, r, "PHP")).not.toContain("undefined");
    }
    const essential = result.plans[0]!;
    expect(essential.reasons.design).toEqual({ code: "required" });
    expect(essential.reasons.rich).toEqual({ code: "conflict", otherId: "simple" });
    const maximum = result.plans.at(-1)!;
    expect(maximum.reasons.index).toEqual({ code: "needed_by", otherId: "search" });
    expect(maximum.reasons.blog).toMatchObject({ code: "over_budget", overMinor: 150 });
  });

  it("reports the shortfall when the budget is impossible", () => {
    expect(planForBudget(site, 599)).toEqual({ status: "impossible", minimumMinor: 600, shortfallMinor: 1, minimumIds: ["design", "simple"], exact: true });
    expect(planForBudget(site, 0).status).toBe("impossible");
    expect(planForBudget(site, 600).status).toBe("ok");
  });

  it("takes discounts into account", () => {
    const c = content({ deliverables: [item("a", { required: true, priceMinor: 1000 }), item("b", { priceMinor: 1000 })], discounts: [percent(1000), fixed(300)] });
    const result = planForBudget(c, 1500);
    expect(result.status === "ok" && result.plans.at(-1)!.ids).toEqual(["a", "b"]);
    expect(planForBudget(c, 1499).status === "ok" && (planForBudget(c, 1499) as { plans: unknown[] }).plans).toHaveLength(1);
  });

  it("merges goals that reach the same selection", () => {
    const c = content({ deliverables: [item("a", { required: true })] });
    const result = planForBudget(c, 1_000_000);
    expect(result.status === "ok" && result.plans.map((p) => [p.key, p.alsoKeys])).toEqual([["essential", ["recommended", "maximum"]]]);
  });

  it("matches brute force on random proposals", () => {
    let compared = 0;
    let impossible = 0;
    for (let seed = 1; seed <= 90; seed++) {
      const c = randomScope(seed, 10);
      const next = random(seed + 999);
      const all = priceSelection(c, c.deliverables.map((d) => d.id)).totalMinor;
      for (const budget of [Math.floor(next() * all), all]) {
        const truth = bruteForce(c, budget);
        const result = planForBudget(c, budget);
        if (result.status === "invalid") {
          expect(truth.cheapest, `seed ${seed}`).toBe(Infinity);
        } else if (result.status === "impossible") {
          impossible++;
          expect(result.minimumMinor, `seed ${seed}`).toBe(truth.cheapest);
        } else {
          compared++;
          expect(result.plans[0]!.price.totalMinor, `seed ${seed}`).toBe(truth.cheapest);
          const max = result.plans.find((p) => p.key === "maximum" || p.alsoKeys.includes("maximum"))!;
          expect(valueOf(c, max.ids), `seed ${seed} budget ${budget}`).toBe(truth.best);
          for (const p of result.plans) {
            expect(validateSelection(c, p.ids), `seed ${seed}`).toEqual([]);
            expect(p.price.totalMinor).toBeLessThanOrEqual(budget);
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(60);
    expect(impossible).toBeGreaterThan(10);
  });

  it("finds the affordable option even when it hides behind a tempting free one", () => {
    // Found in review: the free item needs a costly prerequisite, and nine more groups follow.
    const groups = Array.from({ length: 10 }, (_, i) => group(`g${i}`, "exactly_one"));
    const c = content({
      choiceGroups: groups,
      deliverables: [
        item("costly", { priceMinor: 100 }),
        item("free", { choiceGroupId: "g0", priceMinor: 0, dependsOn: ["costly"] }),
        item("plain", { choiceGroupId: "g0", priceMinor: 1 }),
        ...groups.slice(1).flatMap((g) => [0, 1, 2, 3].map((n) => item(`${g.id}-${n}`, { choiceGroupId: g.id, priceMinor: 1 }))),
      ],
    });
    const result = planForBudget(c, 10);
    expect(result.status === "ok" && result.plans[0]).toMatchObject({ exact: true, price: { totalMinor: 10 } });
    expect(planForBudget(c, 9)).toMatchObject({ status: "impossible", minimumMinor: 10, exact: true });
  });

  it("is deterministic and quick at the largest size allowed", () => {
    const c = randomScope(42, 80);
    const all = priceSelection(c, c.deliverables.map((d) => d.id)).totalMinor;
    const started = performance.now();
    const first = planForBudget(c, Math.floor(all / 2));
    expect(performance.now() - started).toBeLessThan(1500);
    expect(planForBudget(structuredClone(c), Math.floor(all / 2))).toEqual(first);
  });
});
