import { describe, expect, it } from "vitest";
import { describeBlocked, describeChanges } from "@/domain/explain";
import { closure, findCycle, indexById, wouldCreateCycle } from "@/domain/graph";
import { checkPublishable } from "@/domain/publish-checks";
import { cheapestCompletion, completeSelection, suggestedSelection, toggle, validateSelection, type Selection } from "@/domain/selection";
import { content, group, item, random, randomScope } from "./fixtures";

const start = (ids: string[], auto: string[] = []): Selection => ({ ids, auto });
const errors = (c: ReturnType<typeof content>) =>
  checkPublishable(c, "2027-01-01").filter((i) => i.severity === "error").map((i) => i.message);

describe("dependency graph", () => {
  const chain = [item("a", { dependsOn: ["b"] }), item("b", { dependsOn: ["c"] }), item("c"), item("d")];

  it("resolves transitive dependencies", () => {
    expect([...closure(indexById(chain), ["a"])].sort()).toEqual(["a", "b", "c"]);
  });

  it("finds cycles of any length and ignores missing references", () => {
    expect(findCycle(chain)).toBeNull();
    expect(findCycle([item("a", { dependsOn: ["ghost"] })])).toBeNull();
    expect(findCycle([item("a", { dependsOn: ["a"] })])).toEqual(["a"]);
    const loop = [item("x"), item("a", { dependsOn: ["b"] }), item("b", { dependsOn: ["c"] }), item("c", { dependsOn: ["a"] })];
    expect(findCycle(loop)).toEqual(["a", "b", "c"]);
  });

  it("predicts whether a new link would close a loop", () => {
    expect(wouldCreateCycle(chain, "c", "a")).toBe(true);
    expect(wouldCreateCycle(chain, "a", "a")).toBe(true);
    expect(wouldCreateCycle(chain, "d", "a")).toBe(false);
  });

  it("terminates on cyclic drafts and refuses to publish them", () => {
    const c = content({ deliverables: [item("a", { dependsOn: ["b"] }), item("b", { dependsOn: ["a"] })] });
    expect(closure(indexById(c.deliverables), ["a"]).size).toBe(2);
    expect(() => suggestedSelection(c)).not.toThrow();
    expect(errors(c)[0]).toContain("Item a → Item b → Item a");
  });
});

describe("selecting", () => {
  const shop = content({
    choiceGroups: [group("host")],
    deliverables: [
      item("base", { required: true }),
      item("catalog"),
      item("checkout", { dependsOn: ["catalog"] }),
      item("loyalty", { dependsOn: ["checkout"] }),
      item("basic", { choiceGroupId: "host" }),
      item("managed", { choiceGroupId: "host" }),
      item("alerts", { dependsOn: ["managed"] }),
    ],
  });

  it("adds everything an item needs and says why", () => {
    const result = toggle(shop, start(["base"]), "loyalty");
    if (!result.ok) throw new Error("blocked");
    expect(result.selection.ids).toEqual(["base", "catalog", "checkout", "loyalty"]);
    expect(result.selection.auto).toEqual(["catalog", "checkout"]);
    expect(describeChanges(shop, result.changes)).toBe(
      "Item loyalty added. Also added Item catalog and Item checkout, which it needs.",
    );
  });

  it("removes automatic additions once nothing needs them", () => {
    const added = toggle(shop, start(["base"]), "loyalty");
    if (!added.ok) throw new Error("blocked");
    const removed = toggle(shop, added.selection, "loyalty");
    if (!removed.ok) throw new Error("blocked");
    expect(removed.selection.ids).toEqual(["base"]);
  });

  it("keeps a dependency the client chose directly", () => {
    let s = start(["base"]);
    for (const id of ["catalog", "checkout", "checkout"]) {
      const r = toggle(shop, s, id);
      if (!r.ok) throw new Error("blocked");
      s = r.selection;
    }
    expect(s.ids).toEqual(["base", "catalog"]);
  });

  it("removes dependents along with what they need", () => {
    const r = toggle(shop, start(["base", "catalog", "checkout", "loyalty"]), "catalog");
    if (!r.ok) throw new Error("blocked");
    expect(r.selection.ids).toEqual(["base"]);
    expect(describeChanges(shop, r.changes)).toContain("which need Item catalog");
  });

  it("swaps mutually exclusive options and drops what relied on the old one", () => {
    const r = toggle(shop, start(["base", "managed", "alerts"]), "basic");
    if (!r.ok) throw new Error("blocked");
    expect(r.selection.ids).toEqual(["base", "basic"]);
    expect(r.changes.map((c) => [c.id, c.reason])).toEqual([
      ["basic", "requested"],
      ["managed", "conflict"],
      ["alerts", "dependent"],
    ]);
  });

  it("swaps an option pulled in through a dependency", () => {
    const r = toggle(shop, start(["base", "basic"]), "alerts");
    if (!r.ok) throw new Error("blocked");
    expect(r.selection.ids).toEqual(["base", "managed", "alerts"]);
  });

  it("refuses to remove required items or what they need", () => {
    const c = content({ deliverables: [item("a", { required: true, dependsOn: ["b"] }), item("b")] });
    const a = toggle(c, start(["a", "b"]), "a");
    const b = toggle(c, start(["a", "b"]), "b");
    expect(a).toEqual({ ok: false, blocked: { code: "required" } });
    expect(b).toEqual({ ok: false, blocked: { code: "needed_by_required", otherId: "a" } });
    if (!b.ok) expect(describeBlocked(c, b.blocked)).toBe("Item a is always included and needs this.");
  });

  it("refuses an option that conflicts with required work", () => {
    const c = content({
      choiceGroups: [group("g")],
      deliverables: [item("a", { required: true, dependsOn: ["x"] }), item("x", { choiceGroupId: "g" }), item("y", { choiceGroupId: "g" })],
    });
    expect(toggle(c, start(["a", "x"]), "y")).toEqual({ ok: false, blocked: { code: "conflicts_with_required", otherId: "x" } });
  });

  it("keeps one option in an exactly-one group", () => {
    const c = content({
      choiceGroups: [group("g", "exactly_one")],
      deliverables: [item("x", { choiceGroupId: "g" }), item("y", { choiceGroupId: "g", priceMinor: 1 })],
    });
    expect(suggestedSelection(c).ids).toEqual(["y"]);
    expect(toggle(c, start(["y"]), "y")).toEqual({ ok: false, blocked: { code: "only_choice", groupId: "g" } });
    const swapped = toggle(c, start(["y"]), "x");
    expect(swapped.ok && swapped.selection.ids).toEqual(["x"]);
  });

  it("stays valid through any sequence of clicks", () => {
    let clicks = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const c = randomScope(seed, 12);
      const next = random(seed * 31);
      let s = suggestedSelection(c);
      if (!cheapestCompletion(c, c.deliverables.filter((d) => d.required).map((d) => d.id))) continue;
      expect(validateSelection(c, s.ids), `seed ${seed}`).toEqual([]);
      for (let i = 0; i < 25; i++) {
        const id = c.deliverables[Math.floor(next() * c.deliverables.length)]!.id;
        const was = s.ids.includes(id);
        const r = toggle(c, s, id);
        if (!r.ok) continue;
        s = r.selection;
        clicks++;
        expect(validateSelection(c, s.ids), `seed ${seed}, click ${id}`).toEqual([]);
        expect(s.ids.includes(id)).toBe(!was);
      }
    }
    expect(clicks).toBeGreaterThan(500);
  });
});

describe("completing a selection", () => {
  it("matches brute force across several exactly-one groups with shared prerequisites", () => {
    let found = 0;
    let none = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const next = random(seed * 17);
      const groups = [0, 1, 2].map((g) => group(`g${g}`, "exactly_one"));
      const c = content({
        choiceGroups: groups,
        deliverables: Array.from({ length: 11 }, (_, i) =>
          item(`d${i}`, {
            priceMinor: Math.floor(next() * 9),
            choiceGroupId: next() < 0.6 ? `g${Math.floor(next() * 3)}` : null,
            dependsOn: i > 0 && next() < 0.45 ? [`d${Math.floor(next() * i)}`] : [],
          }),
        ),
      });
      let cheapest = Infinity;
      for (let mask = 0; mask < 1 << 11; mask++) {
        const ids = c.deliverables.filter((_, i) => mask & (1 << i)).map((d) => d.id);
        if (validateSelection(c, ids).length === 0) cheapest = Math.min(cheapest, c.deliverables.reduce((s, d) => s + (ids.includes(d.id) ? d.priceMinor : 0), 0));
      }
      const result = completeSelection(c, []);
      if (result.status !== "found") {
        none++;
        expect([result.status, cheapest], `seed ${seed}`).toEqual(["none", Infinity]);
        continue;
      }
      found++;
      expect(result.exact).toBe(true);
      expect(validateSelection(c, c.deliverables.filter((d) => result.ids.has(d.id)).map((d) => d.id)), `seed ${seed}`).toEqual([]);
      expect(c.deliverables.reduce((s, d) => s + (result.ids.has(d.id) ? d.priceMinor : 0), 0), `seed ${seed}`).toBe(cheapest);
    }
    expect(found).toBeGreaterThan(30);
    expect(none).toBeGreaterThan(5);
  });

  it("stays exact when large prices are shared between many groups", () => {
    // Found in review: fractional shares once rounded up and hid the option that is one unit cheaper.
    const rest = Array.from({ length: 6 }, (_, i) => group(`g${i}`, "exactly_one"));
    const c = content({
      choiceGroups: [group("first", "exactly_one"), ...rest],
      deliverables: [
        item("x", { priceMinor: 999_999_999_998 }),
        item("y", { priceMinor: 999_999_999_999 }),
        item("a", { choiceGroupId: "first", priceMinor: 0 }),
        item("b", { choiceGroupId: "first", priceMinor: 0 }),
        ...rest.flatMap((g) => [
          item(`${g.id}-a`, { choiceGroupId: g.id, priceMinor: 0, dependsOn: ["a", "y"] }),
          item(`${g.id}-b`, { choiceGroupId: g.id, priceMinor: 0, dependsOn: ["b", "x"] }),
        ]),
      ],
    });
    const result = completeSelection(c, []);
    expect(result.status === "found" && [result.exact, result.ids.has("x"), result.ids.has("y")]).toEqual([true, true, false]);
  });

  it("rules out a hopeless group at once, however many choices come before it", () => {
    const groups = Array.from({ length: 9 }, (_, i) => group(`g${i}`, "exactly_one"));
    const c = content({
      choiceGroups: [...groups, group("rival"), group("stuck", "exactly_one")],
      deliverables: [
        ...groups.flatMap((g) => Array.from({ length: 8 }, (_, n) => item(`${g.id}-${n}`, { choiceGroupId: g.id }))),
        item("r1", { choiceGroupId: "rival" }),
        item("r2", { choiceGroupId: "rival" }),
        item("s1", { choiceGroupId: "stuck", dependsOn: ["r1", "r2"] }),
        item("s2", { choiceGroupId: "stuck", dependsOn: ["r1", "r2"] }),
      ],
    });
    const started = performance.now();
    expect(completeSelection(c, [])).toEqual({ status: "none" });
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("gives up within its limit and says so instead of claiming an answer", () => {
    // Pigeonhole: eleven groups that each need one of ten slots. Proving it impossible takes too long.
    const slots = Array.from({ length: 10 }, (_, n) => group(`slot${n}`));
    const groups = Array.from({ length: 11 }, (_, g) => group(`g${g}`, "exactly_one"));
    const c = content({
      choiceGroups: [...groups, ...slots],
      deliverables: groups.flatMap((g) =>
        slots.flatMap((s) => [item(`${g.id}-${s.id}-seat`, { choiceGroupId: s.id }), item(`${g.id}-${s.id}`, { choiceGroupId: g.id, dependsOn: [`${g.id}-${s.id}-seat`] })]),
      ),
    });
    const started = performance.now();
    expect(completeSelection(c, [])).toEqual({ status: "unknown" });
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("validating what a browser sends", () => {
  const c = content({
    choiceGroups: [group("g"), group("must", "exactly_one")],
    deliverables: [
      item("a", { required: true }),
      item("b"),
      item("c", { dependsOn: ["b"] }),
      item("x", { choiceGroupId: "g" }),
      item("y", { choiceGroupId: "g" }),
      item("m", { choiceGroupId: "must" }),
      item("n", { choiceGroupId: "must" }),
    ],
  });
  it.each([
    [["a", "m", "ghost"], "unknown"],
    [["a", "a", "m"], "duplicate"],
    [["m"], "missing_required"],
    [["a", "c", "m"], "missing_dependency"],
    [["a", "x", "y", "m"], "conflict"],
    [["a"], "unfilled_group"],
  ])("rejects %j as %s", (ids, code) => {
    expect(validateSelection(c, ids).map((i) => i.code)).toContain(code);
  });
  it("accepts a valid selection", () => expect(validateSelection(c, ["a", "b", "c", "x", "m"])).toEqual([]));
});

describe("publish checks", () => {
  it("passes a sound proposal", () => expect(errors(content())).toEqual([]));

  it("catches impossible and unselectable scope", () => {
    const g = [group("g")];
    const x = item("x", { choiceGroupId: "g" });
    const y = item("y", { choiceGroupId: "g" });
    expect(errors(content({ choiceGroups: g, deliverables: [item("a", { required: true, dependsOn: ["x", "y"] }), x, y] }))[0]).toContain("only one can be chosen");
    expect(errors(content({ choiceGroups: g, deliverables: [x, y, item("z", { dependsOn: ["x", "y"] })] }))[0]).toContain("can never be selected");
    expect(errors(content({ choiceGroups: g, deliverables: [x] }))[0]).toContain("at least two options");
  });

  it("catches missing basics, bad shares and past expiry", () => {
    const bad = content({ title: " ", client: { name: "", company: "", email: "" }, expiresOn: "2026-12-31" });
    bad.milestones[0]!.shareBp = 5000;
    expect(errors(bad)).toEqual([
      "Add a project title.",
      "Add the client's name or company.",
      "The expiry date has passed. Choose a later date.",
      "Payment shares add up to 50%. They must total 100%.",
    ]);
  });
});
