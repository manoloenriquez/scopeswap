import type { Currency, ProposalContent, Settings, StoredStatus, Studio } from "@/domain/schema";

export type ProposalContentLike = ProposalContent;

export interface WorkspaceRecord {
  id: string;
  settings: Settings;
  updatedAt: string;
}

export interface ProposalRecord {
  id: string;
  workspaceId: string;
  /** Stored status. Use `effectiveStatus` for display, which adds `expired`. */
  status: StoredStatus;
  shareToken: string;
  isDemo: boolean;
  archivedAt: string | null;
  /** Current draft. Matches the current version unless `draftDirty`. */
  draft: ProposalContent;
  /** Optimistic lock, incremented by every draft write and publish. */
  revision: number;
  /** The draft differs from the current version, or was never published. */
  draftDirty: boolean;
  /** A new revision was opened on an accepted proposal, so the draft may be edited. */
  revisionOpen: boolean;
  currentVersionId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Immutable. */
export interface VersionRecord {
  id: string;
  proposalId: string;
  number: number;
  content: ProposalContent;
  studio: Studio;
  suggestedTotalMinor: number;
  fullTotalMinor: number;
  publishedAt: string;
}

export interface SnapshotLine {
  id: string;
  title: string;
  category: string;
  priceMinor: number;
  effortHours: number;
}

/** Everything needed to show what was agreed, without recomputing it. */
export interface AcceptanceSnapshot {
  currency: Currency;
  selectedIds: string[];
  lines: SnapshotLine[];
  subtotalMinor: number;
  discounts: { label: string; amountMinor: number }[];
  totalMinor: number;
  effortHours: number;
  workingDays: number;
  startOn: string;
  deliverOn: string;
  payments: { title: string; description: string; shareBp: number; amountMinor: number; dueOn: string }[];
}

/** Immutable. */
export interface AcceptanceRecord {
  id: string;
  proposalId: string;
  versionId: string;
  versionNumber: number;
  clientName: string;
  snapshot: AcceptanceSnapshot;
  acceptedAt: string;
}

export interface ConfigurationRecord {
  id: string;
  proposalId: string;
  versionId: string;
  versionNumber: number;
  clientName: string;
  message: string;
  snapshot: AcceptanceSnapshot;
  createdAt: string;
}

export const ACTIVITY_TYPES = [
  "created",
  "duplicated",
  "published",
  "viewed",
  "configuration_sent",
  "accepted",
  "declined",
  "archived",
  "restored",
  "revision_opened",
  "link_replaced",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface ActivityRecord {
  id: string;
  proposalId: string;
  proposalTitle: string;
  type: ActivityType;
  detail: string;
  createdAt: string;
}
