import { z } from "zod";

/**
 * The proposal document. Drafts are stored with `draftContentSchema`, which only
 * guarantees shape and safe numeric ranges. Business rules (a title exists, the
 * dependency graph is acyclic, payments total 100%) are checked by `checkPublishable`.
 */

export const CURRENCIES = ["PHP", "USD", "EUR", "GBP", "AUD", "SGD", "JPY"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const IMPACTS = ["high", "medium", "low"] as const;
export type Impact = (typeof IMPACTS)[number];

/** One trillion minor units. Keeps every sum far inside the safe integer range. */
export const MAX_MINOR = 1_000_000_000_000;
export const MAX_DELIVERABLES = 80;

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const text = (max: number) => z.string().max(max);

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Not a real date");

export const minor = z.number().int().min(0).max(MAX_MINOR);
export const basisPoints = z.number().int().min(0).max(10_000);

export const categorySchema = z.object({ id, name: text(120), description: text(400) });

export const choiceGroupSchema = z.object({
  id,
  name: text(120),
  description: text(400),
  mode: z.enum(["at_most_one", "exactly_one"]),
});

export const deliverableSchema = z.object({
  id,
  categoryId: id,
  title: text(160),
  summary: text(300),
  details: text(3000),
  priceMinor: minor,
  /** Hours of work, in half-hour steps. */
  effortHours: z.number().min(0).max(5000).multipleOf(0.5),
  required: z.boolean(),
  /** Optional items the studio preselects. */
  suggested: z.boolean(),
  impact: z.enum(IMPACTS),
  dependsOn: z.array(id).max(MAX_DELIVERABLES),
  choiceGroupId: id.nullable(),
});

export const milestoneSchema = z.object({
  id,
  title: text(160),
  description: text(400),
  /** Share of the total, in basis points. */
  shareBp: basisPoints,
  /** Point in the schedule when it falls due: 0 is kickoff, 10000 is delivery. */
  progressBp: basisPoints,
});

export const discountSchema = z.discriminatedUnion("type", [
  z.object({ id, label: text(120), type: z.literal("fixed"), amountMinor: minor }),
  z.object({ id, label: text(120), type: z.literal("percent"), percentBp: basisPoints }),
]);

export const clientSchema = z.object({
  name: text(120),
  company: text(160),
  email: z.union([z.literal(""), z.email().max(200)]),
});

export const proposalContentSchema = z.object({
  title: text(200),
  client: clientSchema,
  intro: text(4000),
  description: text(8000),
  currency: z.enum(CURRENCIES),
  expiresOn: isoDate.nullable(),
  startOn: isoDate.nullable(),
  capacityHoursPerWeek: z.number().int().min(1).max(400),
  bufferPercent: z.number().int().min(0).max(100),
  categories: z.array(categorySchema).max(30),
  choiceGroups: z.array(choiceGroupSchema).max(10),
  deliverables: z.array(deliverableSchema).max(MAX_DELIVERABLES),
  milestones: z.array(milestoneSchema).max(12),
  discounts: z.array(discountSchema).max(6),
  paymentTerms: text(4000),
  /** Shown to the client. */
  notes: text(4000),
  /** Never leaves the workspace. */
  internalNotes: text(4000),
});

export type Category = z.infer<typeof categorySchema>;
export type ChoiceGroup = z.infer<typeof choiceGroupSchema>;
export type Deliverable = z.infer<typeof deliverableSchema>;
export type Milestone = z.infer<typeof milestoneSchema>;
export type Discount = z.infer<typeof discountSchema>;
export type ProposalContent = z.infer<typeof proposalContentSchema>;

/** The part of a proposal the engine needs. Public and private objects both satisfy it. */
export type Scope = Pick<ProposalContent, "deliverables" | "choiceGroups" | "discounts">;

export const selectionSchema = z.array(id).max(MAX_DELIVERABLES);

export const settingsSchema = z.object({
  ownerName: z.string().trim().min(1, "Enter your name").max(120),
  ownerRole: text(120),
  email: z.union([z.literal(""), z.email("Enter a valid email address").max(200)]),
  businessName: z.string().trim().min(1, "Enter a business name").max(160),
  location: text(160),
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown timezone"),
  defaultCurrency: z.enum(CURRENCIES),
  capacityHoursPerWeek: z.number("Enter weekly hours").int("Use whole hours").min(1, "At least 1 hour").max(400, "At most 400 hours"),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex color"),
  defaultTerms: text(4000),
  /** A PNG, JPEG or WebP data URL, checked against its magic bytes on upload. */
  logoDataUrl: z.string().max(700_000).nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;

/** Studio identity frozen into each published version. Its timezone decides when that version expires. */
export type Studio = Pick<Settings, "businessName" | "ownerName" | "ownerRole" | "email" | "location" | "accentColor" | "logoDataUrl" | "timezone">;

export const STATUSES = ["draft", "published", "viewed", "accepted", "declined", "expired"] as const;
export type Status = (typeof STATUSES)[number];
/** `expired` is derived from the date, so it is never written. */
export type StoredStatus = Exclude<Status, "expired">;
