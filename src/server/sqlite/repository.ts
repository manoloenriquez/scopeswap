import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { ProposalContent, Settings, StoredStatus } from "@/domain/schema";
import type {
  AcceptanceRecord,
  AcceptanceSnapshot,
  ActivityRecord,
  ActivityType,
  ConfigurationRecord,
  ProposalRecord,
  VersionRecord,
  WorkspaceRecord,
} from "../records";
import type {
  ClientRepository,
  DecisionFailure,
  DecisionResult,
  DecisionTarget,
  OpenedLink,
  PublishInput,
  PublishResult,
  SaveResult,
  WorkspaceRepository,
} from "../repository";
import { GUARDS, SCHEMA_VERSION, TABLES } from "./schema";

const WORKSPACE_ID = "local";
export const CONFIGURATION_LIMIT = 20;

type Row = Record<string, SQLInputValue>;
const str = (v: SQLInputValue | undefined) => String(v);
const orNull = (v: SQLInputValue | undefined) => (v === null || v === undefined ? null : String(v));
const json = <T>(v: SQLInputValue | undefined) => JSON.parse(String(v)) as T;

export class SqliteRepository implements WorkspaceRepository, ClientRepository {
  private readonly db: DatabaseSync;

  constructor(
    path: string,
    protected readonly now: () => Date = () => new Date(),
  ) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.atomic(() => {
      const version = Number(this.one("PRAGMA user_version")!.user_version);
      if (version === 0) this.db.exec(`${TABLES}${GUARDS}PRAGMA user_version = ${SCHEMA_VERSION};`);
      else if (version !== SCHEMA_VERSION) throw new Error(`Database schema ${version} is not supported by this build (expected ${SCHEMA_VERSION}).`);
    });
  }

  /** The same database seen through a different clock. Used to seed history. */
  withClock(now: () => Date): SqliteRepository {
    return Object.create(this, { now: { value: now } }) as SqliteRepository;
  }

  close() {
    this.db.close();
  }

  // Everything below is synchronous inside `atomic`, so no other request can interleave.
  private atomic<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private one(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).get(...args) as Row | undefined;
  }
  private all(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).all(...args) as Row[];
  }
  private run(sql: string, ...args: SQLInputValue[]) {
    return Number(this.db.prepare(sql).run(...args).changes);
  }
  private stamp() {
    return this.now().toISOString();
  }

  /** Creates the workspace on first run. Returns false when it already existed. */
  initialize(settings: Settings): boolean {
    return (
      this.run(
        "INSERT INTO workspace (id, settings, updated_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        WORKSPACE_ID,
        JSON.stringify(settings),
        this.stamp(),
      ) === 1
    );
  }

  /** Removes sample proposals only, including accepted ones, which no other path can delete. */
  removeDemoProposals() {
    this.atomic(() => {
      this.db.exec("DROP TRIGGER acceptances_no_delete");
      this.run("DELETE FROM acceptances WHERE proposal_id IN (SELECT id FROM proposals WHERE is_demo = 1)");
      this.run("DELETE FROM proposals WHERE is_demo = 1");
      this.db.exec(
        "CREATE TRIGGER acceptances_no_delete BEFORE DELETE ON acceptances BEGIN SELECT RAISE(ABORT, 'acceptances are immutable'); END;",
      );
    });
  }

  async getWorkspace(): Promise<WorkspaceRecord> {
    const row = this.one("SELECT * FROM workspace WHERE id = ?", WORKSPACE_ID);
    if (!row) throw new Error("Workspace has not been initialized.");
    return { id: str(row.id), settings: json(row.settings), updatedAt: str(row.updated_at) };
  }

  async updateSettings(settings: Settings) {
    this.run("UPDATE workspace SET settings = ?, updated_at = ? WHERE id = ?", JSON.stringify(settings), this.stamp(), WORKSPACE_ID);
  }

  async listProposals() {
    return this.all("SELECT * FROM proposals ORDER BY updated_at DESC, id").map(toProposal);
  }
  async getProposal(id: string) {
    const row = this.one("SELECT * FROM proposals WHERE id = ?", id);
    return row ? toProposal(row) : null;
  }
  async getProposalByToken(token: string) {
    const row = this.one("SELECT * FROM proposals WHERE share_token = ?", token);
    return row ? toProposal(row) : null;
  }

  async createProposal(input: { content: ProposalContent; isDemo?: boolean; copiedFrom?: string }) {
    return this.atomic(() => {
      const id = randomUUID();
      const at = this.stamp();
      this.run(
        "INSERT INTO proposals (id, workspace_id, status, share_token, is_demo, draft, created_at, updated_at) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?)",
        id, WORKSPACE_ID, newToken(), input.isDemo ? 1 : 0, JSON.stringify(input.content), at, at,
      );
      this.log(id, input.copiedFrom ? "duplicated" : "created", input.copiedFrom ? `Copied from ${input.copiedFrom}` : "");
      return toProposal(this.one("SELECT * FROM proposals WHERE id = ?", id)!);
    });
  }

  private writeDraft(id: string, content: ProposalContent, expected: number, unlock: boolean): SaveResult {
    return this.atomic(() => {
      const row = this.one("SELECT * FROM proposals WHERE id = ?", id);
      if (!row) return { ok: false, reason: "not_found" };
      if (!unlock && row.status === "accepted" && !row.revision_open) return { ok: false, reason: "locked" };
      if (row.revision !== expected) return { ok: false, reason: "conflict" };
      const text = JSON.stringify(content);
      const live = row.current_version_id ? this.one("SELECT content FROM proposal_versions WHERE id = ?", row.current_version_id) : undefined;
      const savedAt = this.stamp();
      const opened = row.revision_open || (unlock && row.status === "accepted") ? 1 : 0;
      this.run(
        "UPDATE proposals SET draft = ?, revision = revision + 1, draft_dirty = ?, revision_open = ?, updated_at = ? WHERE id = ?",
        text, live?.content === text ? 0 : 1, opened, savedAt, id,
      );
      if (unlock) this.log(id, "revision_opened", "");
      return { ok: true, revision: expected + 1, savedAt };
    });
  }
  async saveDraft(id: string, content: ProposalContent, expectedRevision: number) {
    return this.writeDraft(id, content, expectedRevision, false);
  }
  async openRevision(id: string, content: ProposalContent, expectedRevision: number) {
    return this.writeDraft(id, content, expectedRevision, true);
  }

  async setArchived(id: string, archived: boolean) {
    return this.atomic(() => {
      const row = this.one("SELECT archived_at FROM proposals WHERE id = ?", id);
      if (!row) return false;
      if ((row.archived_at !== null) === archived) return true;
      this.run("UPDATE proposals SET archived_at = ? WHERE id = ?", archived ? this.stamp() : null, id);
      this.log(id, archived ? "archived" : "restored", "");
      return true;
    });
  }

  async deleteProposal(id: string) {
    return this.atomic(() => {
      if (this.one("SELECT 1 AS x FROM acceptances WHERE proposal_id = ? LIMIT 1", id)) return "has_acceptance" as const;
      return this.run("DELETE FROM proposals WHERE id = ?", id) ? ("deleted" as const) : ("not_found" as const);
    });
  }

  async replaceShareToken(id: string) {
    return this.atomic(() => {
      const token = newToken();
      if (!this.run("UPDATE proposals SET share_token = ? WHERE id = ?", token, id)) return null;
      this.log(id, "link_replaced", "");
      return token;
    });
  }

  /** Whether the owner ever withdrew a link to this proposal. */
  linkWasReplaced(id: string): boolean {
    return this.one("SELECT 1 AS x FROM activity WHERE proposal_id = ? AND type = 'link_replaced' LIMIT 1", id) !== undefined;
  }

  async publish(id: string, expectedRevision: number, frozen: PublishInput): Promise<PublishResult> {
    return this.atomic(() => {
      const row = this.one("SELECT * FROM proposals WHERE id = ?", id);
      if (!row) return { ok: false, reason: "not_found" };
      if (row.status === "accepted" && !row.revision_open) return { ok: false, reason: "locked" };
      if (row.revision !== expectedRevision) return { ok: false, reason: "conflict" };
      const last = this.one("SELECT coalesce(max(number), 0) AS n FROM proposal_versions WHERE proposal_id = ?", id)!;
      const number = Number(last.n) + 1;
      const versionId = randomUUID();
      const at = this.stamp();
      this.run(
        "INSERT INTO proposal_versions (id, proposal_id, number, content, studio, suggested_total_minor, full_total_minor, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        versionId, id, number, str(row.draft), JSON.stringify(frozen.studio), frozen.suggestedTotalMinor, frozen.fullTotalMinor, at,
      );
      this.run(
        "UPDATE proposals SET status = 'published', current_version_id = ?, draft_dirty = 0, revision_open = 0, revision = revision + 1, updated_at = ? WHERE id = ?",
        versionId, at, id,
      );
      this.log(id, "published", `Version ${number}`);
      return { ok: true, version: toVersion(this.one("SELECT * FROM proposal_versions WHERE id = ?", versionId)!), revision: expectedRevision + 1 };
    });
  }

  async listVersions(proposalId: string) {
    return this.all("SELECT * FROM proposal_versions WHERE proposal_id = ? ORDER BY number DESC", proposalId).map(toVersion);
  }
  async getVersion(id: string) {
    const row = this.one("SELECT * FROM proposal_versions WHERE id = ?", id);
    return row ? toVersion(row) : null;
  }
  async getVersions(ids: string[]) {
    return this.all("SELECT * FROM proposal_versions WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).map(toVersion);
  }

  async openLink(token: string, versionId?: string): Promise<OpenedLink | null> {
    const proposal = await this.getProposalByToken(token);
    const wanted = versionId ?? proposal?.currentVersionId;
    const version = proposal && wanted ? await this.getVersion(wanted) : null;
    if (!proposal || version?.proposalId !== proposal.id) return null;
    return { proposal, version, acceptance: (await this.listAcceptances(proposal.id)).find((a) => a.versionId === version.id) ?? null };
  }

  async recordView(token: string, versionId: string) {
    this.atomic(() => {
      const row = this.one("SELECT id FROM proposals WHERE share_token = ? AND current_version_id = ? AND status = 'published' AND archived_at IS NULL", token, versionId);
      if (!row) return;
      this.run("UPDATE proposals SET status = 'viewed' WHERE id = ?", row.id!);
      this.log(str(row.id), "viewed", `Version ${this.versionNumber(versionId)}`);
    });
  }

  /** The gate for every client decision. Runs inside the same transaction as the write. */
  private openForDecision(target: DecisionTarget): { ok: true; id: string } | { ok: false; reason: DecisionFailure } {
    const row = this.one("SELECT * FROM proposals WHERE share_token = ?", target.token);
    if (!row || !row.current_version_id || (row.archived_at !== null && row.status !== "accepted")) return { ok: false, reason: "not_found" };
    if (row.current_version_id !== target.versionId) return { ok: false, reason: "stale" };
    if (row.status === "accepted" || row.status === "declined") return { ok: false, reason: row.status };
    const expiresOn = json<ProposalContent>(this.one("SELECT content FROM proposal_versions WHERE id = ?", target.versionId)!.content).expiresOn;
    if (expiresOn && expiresOn < target.today) return { ok: false, reason: "expired" };
    return { ok: true, id: str(row.id) };
  }

  async accept(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string }): Promise<DecisionResult> {
    return this.atomic(() => {
      const gate = this.openForDecision(input);
      if (!gate.ok) return gate;
      const id = randomUUID();
      const at = this.stamp();
      this.run(
        "INSERT INTO acceptances (id, proposal_id, version_id, client_name, snapshot, accepted_at) VALUES (?, ?, ?, ?, ?, ?)",
        id, gate.id, input.versionId, input.clientName, JSON.stringify(input.snapshot), at,
      );
      // An unpublished draft is kept but locked. The studio can pick it up again in a new revision.
      this.run("UPDATE proposals SET status = 'accepted', revision_open = 0, revision = revision + 1, updated_at = ? WHERE id = ?", at, gate.id);
      this.log(gate.id, "accepted", `${input.clientName} accepted version ${this.versionNumber(input.versionId)}`);
      return { ok: true, id, at };
    });
  }

  async decline(input: DecisionTarget & { clientName: string; reason: string }): Promise<DecisionResult> {
    return this.atomic(() => {
      const gate = this.openForDecision(input);
      if (!gate.ok) return gate;
      const at = this.stamp();
      this.run("UPDATE proposals SET status = 'declined', updated_at = ? WHERE id = ?", at, gate.id);
      this.log(gate.id, "declined", input.reason ? `${input.clientName}: ${input.reason}` : `${input.clientName} declined`);
      return { ok: true, id: gate.id, at };
    });
  }

  async addConfiguration(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string; message: string }) {
    return this.atomic((): DecisionResult | { ok: false; reason: "limit" } => {
      const gate = this.openForDecision(input);
      if (!gate.ok) return gate;
      const count = Number(this.one("SELECT count(*) AS n FROM configurations WHERE version_id = ?", input.versionId)!.n);
      if (count >= CONFIGURATION_LIMIT) return { ok: false, reason: "limit" };
      const id = randomUUID();
      const at = this.stamp();
      this.run(
        "INSERT INTO configurations (id, proposal_id, version_id, client_name, message, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id, gate.id, input.versionId, input.clientName, input.message, JSON.stringify(input.snapshot), at,
      );
      this.run("UPDATE proposals SET updated_at = ? WHERE id = ?", at, gate.id);
      this.log(gate.id, "configuration_sent", `${input.clientName} sent a configuration`);
      return { ok: true, id, at };
    });
  }

  async listAcceptances(proposalId?: string): Promise<AcceptanceRecord[]> {
    const sql = "SELECT a.*, v.number AS version_number FROM acceptances a JOIN proposal_versions v ON v.id = a.version_id";
    const rows = proposalId
      ? this.all(`${sql} WHERE a.proposal_id = ? ORDER BY a.accepted_at DESC`, proposalId)
      : this.all(`${sql} ORDER BY a.accepted_at DESC`);
    return rows.map((r) => ({
      id: str(r.id),
      proposalId: str(r.proposal_id),
      versionId: str(r.version_id),
      versionNumber: Number(r.version_number),
      clientName: str(r.client_name),
      snapshot: json(r.snapshot),
      acceptedAt: str(r.accepted_at),
    }));
  }

  async listConfigurations(proposalId: string): Promise<ConfigurationRecord[]> {
    return this.all(
      "SELECT c.*, v.number AS version_number FROM configurations c JOIN proposal_versions v ON v.id = c.version_id WHERE c.proposal_id = ? ORDER BY c.created_at DESC, c.rowid DESC",
      proposalId,
    ).map((r) => ({
      id: str(r.id),
      proposalId: str(r.proposal_id),
      versionId: str(r.version_id),
      versionNumber: Number(r.version_number),
      clientName: str(r.client_name),
      message: str(r.message),
      snapshot: json(r.snapshot),
      createdAt: str(r.created_at),
    }));
  }

  async listActivity({ proposalId, limit }: { proposalId?: string; limit: number }): Promise<ActivityRecord[]> {
    const sql = "SELECT a.*, json_extract(p.draft, '$.title') AS title FROM activity a JOIN proposals p ON p.id = a.proposal_id";
    const order = "ORDER BY a.created_at DESC, a.id DESC LIMIT ?";
    const rows = proposalId ? this.all(`${sql} WHERE a.proposal_id = ? ${order}`, proposalId, limit) : this.all(`${sql} ${order}`, limit);
    return rows.map((r) => ({
      id: str(r.id),
      proposalId: str(r.proposal_id),
      proposalTitle: str(r.title),
      type: str(r.type) as ActivityType,
      detail: str(r.detail),
      createdAt: str(r.created_at),
    }));
  }

  private log(proposalId: string, type: ActivityType, detail: string) {
    this.run("INSERT INTO activity (proposal_id, type, detail, created_at) VALUES (?, ?, ?, ?)", proposalId, type, detail, this.stamp());
  }
  private versionNumber(versionId: string) {
    return Number(this.one("SELECT number FROM proposal_versions WHERE id = ?", versionId)!.number);
  }
}

const newToken = () => randomBytes(24).toString("base64url");

const toProposal = (r: Row): ProposalRecord => ({
  id: str(r.id),
  workspaceId: str(r.workspace_id),
  status: str(r.status) as StoredStatus,
  shareToken: str(r.share_token),
  isDemo: r.is_demo === 1,
  archivedAt: orNull(r.archived_at),
  draft: json(r.draft),
  revision: Number(r.revision),
  draftDirty: r.draft_dirty === 1,
  revisionOpen: r.revision_open === 1,
  currentVersionId: orNull(r.current_version_id),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at),
});

const toVersion = (r: Row): VersionRecord => ({
  id: str(r.id),
  proposalId: str(r.proposal_id),
  number: Number(r.number),
  content: json(r.content),
  studio: json(r.studio),
  suggestedTotalMinor: Number(r.suggested_total_minor),
  fullTotalMinor: Number(r.full_total_minor),
  publishedAt: str(r.published_at),
});
