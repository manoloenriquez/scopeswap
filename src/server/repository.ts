import type {
  AcceptanceRecord,
  AcceptanceSnapshot,
  ActivityRecord,
  ConfigurationRecord,
  ProposalRecord,
  VersionRecord,
  WorkspaceRecord,
} from "./records";
import type { ProposalContent, Settings, Studio } from "@/domain/schema";

/**
 * The persistence boundary. Each method is one atomic unit, so an adapter can back it
 * with a synchronous SQLite transaction or a Postgres function without leaking either.
 * Methods that can lose a race return a result instead of throwing. An id that cannot
 * exist is "not found", never an error.
 *
 * There are two interfaces because there are two kinds of caller with different rights.
 * This one is for the studio, and only ever sees the studio's own workspace.
 */
export interface WorkspaceRepository {
  getWorkspace(): Promise<WorkspaceRecord>;
  updateSettings(settings: Settings): Promise<void>;

  listProposals(): Promise<ProposalRecord[]>;
  getProposal(id: string): Promise<ProposalRecord | null>;
  createProposal(input: { content: ProposalContent; copiedFrom?: string }): Promise<ProposalRecord>;
  /** Writes only when `expectedRevision` is still current and the draft is editable. */
  saveDraft(id: string, content: ProposalContent, expectedRevision: number): Promise<SaveResult>;
  setArchived(id: string, archived: boolean): Promise<boolean>;
  /** Refuses when any version was accepted. */
  deleteProposal(id: string): Promise<"deleted" | "has_acceptance" | "not_found">;
  replaceShareToken(id: string): Promise<string | null>;
  /** Replaces the draft with `content` and unlocks an accepted proposal for editing. */
  openRevision(id: string, content: ProposalContent, expectedRevision: number): Promise<SaveResult>;

  /** Freezes the draft at `expectedRevision` as version n+1 and makes it current. */
  publish(id: string, expectedRevision: number, frozen: PublishInput): Promise<PublishResult>;
  listVersions(proposalId: string): Promise<VersionRecord[]>;
  getVersion(id: string): Promise<VersionRecord | null>;
  /** Those that exist, in no particular order. */
  getVersions(ids: string[]): Promise<VersionRecord[]>;

  listAcceptances(proposalId?: string): Promise<AcceptanceRecord[]>;
  listConfigurations(proposalId: string): Promise<ConfigurationRecord[]>;
  listActivity(options: { proposalId?: string; limit: number }): Promise<ActivityRecord[]>;
}

/** For someone holding a share link. Everything is reached through the token. */
export interface ClientRepository {
  /**
   * The proposal behind a link, with its live version or the version named, and that
   * version's acceptance. Null when the link is unknown or the version is not this proposal's.
   */
  openLink(token: string, versionId?: string): Promise<OpenedLink | null>;
  /** Moves published to viewed on the first call; later calls change nothing. */
  recordView(token: string, versionId: string): Promise<void>;
  accept(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string }): Promise<DecisionResult>;
  decline(input: DecisionTarget & { clientName: string; reason: string }): Promise<DecisionResult>;
  addConfiguration(
    input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string; message: string },
  ): Promise<DecisionResult | { ok: false; reason: "limit" }>;
}

export interface OpenedLink {
  proposal: ProposalRecord;
  version: VersionRecord;
  acceptance: AcceptanceRecord | null;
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
