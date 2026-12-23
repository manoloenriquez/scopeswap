import type { ChoiceGroup, Deliverable, Discount, ProposalContent } from "@/domain/schema";

export const item = (id: string, over: Partial<Deliverable> = {}): Deliverable => ({
  id,
  categoryId: "c1",
  title: `Item ${id}`,
  summary: "",
  details: "",
  priceMinor: 100_00,
  effortHours: 8,
  required: false,
  suggested: false,
  impact: "medium",
  dependsOn: [],
  choiceGroupId: null,
  ...over,
});

export const group = (id: string, mode: ChoiceGroup["mode"] = "at_most_one"): ChoiceGroup => ({
  id,
  name: `Group ${id}`,
  description: "",
  mode,
});

export const percent = (bp: number, id = "p"): Discount => ({ id, label: id, type: "percent", percentBp: bp });
export const fixed = (amount: number, id = "f"): Discount => ({ id, label: id, type: "fixed", amountMinor: amount });

export const content = (over: Partial<ProposalContent> = {}): ProposalContent => ({
  title: "Test project",
  client: { name: "Ana Reyes", company: "Reyes Co", email: "ana@example.com" },
  intro: "Hello",
  description: "",
  currency: "PHP",
  expiresOn: "2027-03-31",
  startOn: "2027-03-01",
  capacityHoursPerWeek: 40,
  bufferPercent: 0,
  categories: [{ id: "c1", name: "Core", description: "" }],
  choiceGroups: [],
  deliverables: [item("a", { required: true })],
  milestones: [{ id: "m1", title: "All", description: "", shareBp: 10_000, progressBp: 0 }],
  discounts: [],
  paymentTerms: "Net 15",
  notes: "",
  internalNotes: "Margin is thin",
  ...over,
});

/** Small deterministic generator, so a failing case can be replayed from its seed. */
export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random proposal scope: acyclic by construction, since items only need earlier ones. */
export function randomScope(seed: number, size: number): ProposalContent {
  const next = random(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]!;
  const groups = [group("g1", next() < 0.5 ? "exactly_one" : "at_most_one"), group("g2")];
  const deliverables = Array.from({ length: size }, (_, i) => {
    const inGroup = next() < 0.35;
    return item(`d${i}`, {
      priceMinor: Math.floor(next() * 50) * 100,
      effortHours: Math.floor(next() * 40) / 2,
      required: !inGroup && next() < 0.15,
      suggested: next() < 0.4,
      impact: pick(["high", "medium", "low"] as const),
      choiceGroupId: inGroup ? pick(groups).id : null,
      dependsOn: i > 0 && next() < 0.35 ? [`d${Math.floor(next() * i)}`] : [],
    });
  });
  const discounts = [...(next() < 0.5 ? [percent(Math.floor(next() * 3000))] : []), ...(next() < 0.4 ? [fixed(Math.floor(next() * 5000))] : [])];
  return content({ deliverables, choiceGroups: groups, discounts });
}
