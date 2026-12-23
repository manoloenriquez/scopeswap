import { describe, expect, it } from "vitest";
import { formatMoney, parseMoney, rescale, toInputValue } from "@/domain/money";
import { applyDiscounts, maxSubtotalWithin, priceSelection, shareOf, splitPayments } from "@/domain/pricing";
import { content, fixed, item, percent, random } from "./fixtures";

describe("pricing", () => {
  it("sums only selected items, in minor units", () => {
    const c = content({ deliverables: [item("a", { priceMinor: 199_99 }), item("b", { priceMinor: 1 }), item("c")] });
    expect(priceSelection(c, ["a", "b"])).toEqual({ subtotalMinor: 200_00, discounts: [], totalMinor: 200_00 });
  });

  it("applies discounts in listed order", () => {
    expect(applyDiscounts(1000_00, [percent(1000), fixed(100_00)]).totalMinor).toBe(800_00);
    expect(applyDiscounts(1000_00, [fixed(100_00), percent(1000)]).totalMinor).toBe(810_00);
  });

  it("never discounts below zero and reports what was actually taken off", () => {
    const price = applyDiscounts(50_00, [fixed(40_00, "one"), fixed(40_00, "two"), percent(5000)]);
    expect(price.totalMinor).toBe(0);
    expect(price.discounts.map((d) => d.amountMinor)).toEqual([40_00, 10_00, 0]);
  });

  it("handles a 100% discount and an empty subtotal", () => {
    expect(applyDiscounts(123_45, [percent(10_000)]).totalMinor).toBe(0);
    expect(applyDiscounts(0, [percent(500), fixed(10)]).totalMinor).toBe(0);
  });
});

describe("discount rounding", () => {
  it.each([
    [1, 5000, 1], // 0.5 rounds up
    [3, 5000, 2], // 1.5 rounds up
    [333, 1000, 33], // 33.3 rounds down
    [335, 1000, 34], // 33.5 rounds up
    [99_99, 750, 750], // 749.925
  ])("%i at %i bp takes %i", (amount, bp, expected) => {
    expect(shareOf(amount, bp)).toBe(expected);
  });

  it("stays exact beyond the float-safe product", () => {
    expect(shareOf(999_999_999_999, 9_999)).toBe(999_899_999_999);
  });

  it("never lowers the total when the subtotal rises", () => {
    const rules = [percent(3333), fixed(7), percent(1250, "q")];
    let last = 0;
    for (let s = 0; s < 3000; s++) {
      const { totalMinor } = applyDiscounts(s, rules);
      expect(totalMinor).toBeGreaterThanOrEqual(last);
      last = totalMinor;
    }
  });

  it("finds the largest subtotal that fits a budget", () => {
    const rules = [percent(1000), fixed(500)];
    const max = maxSubtotalWithin(10_000, rules, 1_000_000);
    expect(applyDiscounts(max, rules).totalMinor).toBeLessThanOrEqual(10_000);
    expect(applyDiscounts(max + 1, rules).totalMinor).toBeGreaterThan(10_000);
  });
});

describe("payments", () => {
  const share = (id: string, shareBp: number, progressBp: number) => ({ id, title: id, description: "", shareBp, progressBp });

  it("always sums to the total with no negative payment", () => {
    const next = random(7);
    const plans = [
      [share("a", 2500, 0), share("b", 2500, 3000), share("c", 2500, 6000), share("d", 2500, 10_000)],
      [share("a", 3333, 0), share("b", 3333, 5000), share("c", 3334, 10_000)],
    ];
    for (const total of [0, 1, 2, 3, 100, ...Array.from({ length: 200 }, () => Math.floor(next() * 1e9))]) {
      for (const plan of plans) {
        const amounts = splitPayments(total, plan).map((p) => p.amountMinor);
        expect(amounts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.min(...amounts)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("orders payments by when they fall due", () => {
    const paid = splitPayments(100, [share("late", 5000, 10_000), share("early", 5000, 0)]);
    expect(paid.map((p) => p.milestone.id)).toEqual(["early", "late"]);
  });
});

describe("money text", () => {
  it("formats with decimals only when needed", () => {
    expect(formatMoney(185_000_00, "PHP")).toBe("₱185,000");
    expect(formatMoney(185_000_50, "PHP")).toBe("₱185,000.50");
    expect(formatMoney(5000, "JPY")).toBe("¥5,000");
    expect(formatMoney(-5_00, "USD")).toBe("−$5");
  });

  it("parses what people type and rejects what is not an amount", () => {
    expect(parseMoney("₱185,000.5", "PHP")).toBe(185_000_50);
    expect(parseMoney(" 1 200 ", "USD")).toBe(1200_00);
    expect(parseMoney("0.29", "USD")).toBe(29);
    for (const bad of ["", "abc", "-5", "1.234", "1e5", "1.2.3"]) expect(parseMoney(bad, "USD")).toBeNull();
    expect(parseMoney("10.5", "JPY")).toBeNull();
    expect(parseMoney("99999999999999", "PHP")).toBeNull();
  });

  it("round-trips through an input and rescales between currencies", () => {
    for (const v of [0, 1, 99, 100, 123_45]) expect(parseMoney(toInputValue(v, "PHP"), "PHP")).toBe(v);
    expect(rescale(500_00, "PHP", "JPY")).toBe(500);
    expect(rescale(500, "JPY", "PHP")).toBe(500_00);
  });
});
