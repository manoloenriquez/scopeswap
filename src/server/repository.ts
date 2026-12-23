import type { AcceptanceSnapshot, ProposalContentLike } from "./records";
import type {
  AcceptanceRecord,
  ActivityRecord,
  ActivityType,
  ConfigurationRecord,
  ProposalRecord,
  VersionRecord,
  WorkspaceRecord,
} from "./records";
import type { Settings, Studio } from "@/domain/schema";

/**
 * The persistence boundary. Each method is one atomic unit, so an adapter can back it
 * with a synchronous SQLite transaction or a Postgres function without leaking either.
 * Methods that can lose a race return a result instead of throwing.
 */
export interface Repository {
  getWorkspace(): Promise<WorkspaceRecord>;
  updateSettings(settings: Settings): Promise<void>;

  listProposals(): Promise<ProposalRecord[]>;
  getProposal(id: string): Promise<ProposalRecord | null>;
  getProposalByToken(token: string): Promise<ProposalRecord | null>;
  createProposal(input: { content: ProposalContentLike; isDemo?: boolean; activity: string }): Promise<ProposalRecord>;
  /** Writes only when `expectedRevision` is still current and the draft is editable. */
  saveDraft(id: string, content: ProposalContentLike, expectedRevision: number): Promise<SaveResult>;
  setArchived(id: string, archived: boolean): Promise<boolean>;
  /** Refuses when any version was accepted. */
  deleteProposal(id: string): Promise<"deleted" | "has_acceptance" | "not_found">;
  replaceShareToken(id: string): Promise<string | null>;
  /** Opens an editable draft on a locked proposal, optionally from different content. */
  openRevision(id: string, content: ProposalContentLike): Promise<ProposalRecord | null>;

  /** Freezes the draft at `expectedRevision` as version n+1 and makes it current. */
  publish(id: string, expectedRevision: number, frozen: PublishInput): Promise<PublishResult>;
  listVersions(proposalId: string): Promise<VersionRecord[]>;
  getVersion(id: string): Promise<VersionRecord | null>;

  /** Moves published to viewed on the first call; later calls change nothing. */
  recordView(token: string, versionId: string): Promise<void>;
  accept(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string }): Promise<DecisionResult>;
  decline(input: DecisionTarget & { clientName: string; reason: string }): Promise<DecisionResult>;
  addConfiguration(
    input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string; message: string },
  ): Promise<DecisionResult | { ok: false; reason: "limit" }>;

  listAcceptances(proposalId?: string): Promise<AcceptanceRecord[]>;
  listConfigurations(proposalId: string): Promise<ConfigurationRecord[]>;
  listActivity(options: { proposalId?: string; limit: number }): Promise<ActivityRecord[]>;
  logActivity(input: { proposalId: string; type: ActivityType; detail: string }): Promise<void>;
}

export type SaveResult =
  | { ok: true; revision: number; savedAt: string }
  | { ok: false; reason: "conflict" | "locked" | "not_found" };

export interface PublishInput {
  studio: Studio;
  suggestedTotalMinor: number;
  fullTotalMinor: number;
}
export type PublishResult =
  | { ok: true; version: VersionRecord; revision: number }
  | { ok: false; reason: "conflict" | "locked" | "not_found" };

/** What the client was looking at. `today` is the workspace's calendar date. */
export interface DecisionTarget {
  token: string;
  versionId: string;
  today: string;
}
export type DecisionFailure = "not_found" | "stale" | "expired" | "accepted" | "declined";
export type DecisionResult = { ok: true; id: string; at: string } | { ok: false; reason: DecisionFailure };
