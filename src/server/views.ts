import { quote, type Quote } from "@/domain/quote";
import type { ProposalContent, Status, Studio } from "@/domain/schema";
import { canonical, modelOf, suggestedSelection, validateSelection } from "@/domain/selection";
import type { AcceptanceRecord, AcceptanceSnapshot, ProposalRecord, VersionRecord } from "./records";

/** Adds `expired`, which depends on the date and so is never stored. */
export function effectiveStatus(proposal: Pick<ProposalRecord, "status">, version: VersionRecord | null, today: string): Status {
  const open = proposal.status === "published" || proposal.status === "viewed";
  const expiresOn = version?.content.expiresOn;
  return open && expiresOn && expiresOn < today ? "expired" : proposal.status;
}

/** Turns a validated selection into the permanent record of what it contained. */
export function buildSnapshot(content: Omit<ProposalContent, "internalNotes" | "client">, ids: string[], today: string): AcceptanceSnapshot {
  const q: Quote = quote(content, ids, today);
  const { byId } = modelOf(content);
  const categories = new Map(content.categories.map((c) => [c.id, c.name]));
  return {
    currency: content.currency,
    selectedIds: q.ids,
    lines: q.ids.map((id) => {
      const d = byId.get(id)!;
      return { id, title: d.title, category: categories.get(d.categoryId) ?? "", priceMinor: d.priceMinor, effortHours: d.effortHours };
    }),
    subtotalMinor: q.price.subtotalMinor,
    discounts: q.price.discounts.map((d) => ({ label: d.label, amountMinor: d.amountMinor })),
    totalMinor: q.price.totalMinor,
    effortHours: q.schedule.effortHours,
    workingDays: q.schedule.workingDays,
    startOn: q.schedule.startOn,
    deliverOn: q.schedule.deliverOn,
    payments: q.payments.map((p) => ({
      title: p.milestone.title,
      description: p.milestone.description,
      shareBp: p.milestone.shareBp,
      amountMinor: p.amountMinor,
      dueOn: p.dueOn,
    })),
  };
}

export type PublicContent = Omit<ProposalContent, "internalNotes" | "client"> & { client: { name: string; company: string } };

/** Everything a client's browser receives, and nothing else. */
export interface PublicProposal {
  versionId: string;
  versionNumber: number;
  publishedAt: string;
  status: Exclude<Status, "draft">;
  today: string;
  studio: Studio;
  content: PublicContent;
  acceptance: { id: string; clientName: string; acceptedAt: string; snapshot: AcceptanceSnapshot } | null;
}

/** Lists every field on purpose: a new private field stays private until someone adds it here. */
export function toPublicContent(c: ProposalContent): PublicContent {
  return {
    title: c.title,
    client: { name: c.client.name, company: c.client.company },
    intro: c.intro,
    description: c.description,
    currency: c.currency,
    expiresOn: c.expiresOn,
    startOn: c.startOn,
    capacityHoursPerWeek: c.capacityHoursPerWeek,
    bufferPercent: c.bufferPercent,
    categories: c.categories,
    choiceGroups: c.choiceGroups,
    deliverables: c.deliverables,
    milestones: c.milestones,
    discounts: c.discounts,
    paymentTerms: c.paymentTerms,
    notes: c.notes,
  };
}

export function toPublicProposal(
  proposal: ProposalRecord,
  version: VersionRecord,
  acceptance: AcceptanceRecord | null,
  today: string,
): PublicProposal {
  return {
    versionId: version.id,
    versionNumber: version.number,
    publishedAt: version.publishedAt,
    status: effectiveStatus(proposal, version, today) as PublicProposal["status"],
    today,
    studio: version.studio,
    content: toPublicContent(version.content),
    acceptance: acceptance && {
      id: acceptance.id,
      clientName: acceptance.clientName,
      acceptedAt: acceptance.acceptedAt,
      snapshot: acceptance.snapshot,
    },
  };
}

/** A printable snapshot of the requested items, or of the suggested scope if none were named or they do not fit. */
export function snapshotFor(proposal: PublicProposal, ids: string[] | null): AcceptanceSnapshot {
  const { content, today } = proposal;
  const valid = ids !== null && validateSelection(content, ids).length === 0;
  return buildSnapshot(content, valid ? canonical(content, ids) : suggestedSelection(content).ids, today);
}
