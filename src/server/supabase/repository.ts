import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProposalContent, Settings, StoredStatus, Studio } from "@/domain/schema";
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
  DecisionResult,
  DecisionTarget,
  OpenedLink,
  PublishInput,
  PublishResult,
  SaveResult,
  WorkspaceRepository,
} from "../repository";

/**
 * The rules live in supabase/migrations: every write below is one Postgres function that locks
 * the proposal first. This file only calls them and translates rows.
 */

/** The studio's own workspace, using the signed-in owner's session. Row level security decides what it can see. */
export class SupabaseWorkspaceRepository implements WorkspaceRepository {
  constructor(
    /** Signed in as `ownerId`. */
    private readonly owner: SupabaseClient,
    /** Holds the secret key. Only used to publish, because the totals are the server's word. */
    private readonly service: SupabaseClient,
    /** From verified claims. */
    private readonly ownerId: string,
    /** What a workspace starts with on its owner's first visit. */
    private readonly starter: Settings,
  ) {}

  async getWorkspace(): Promise<WorkspaceRecord> {
    const [row] = await read<WorkspaceRow>(this.owner.from("workspaces").select("*").eq("owner_id", this.ownerId));
    return toWorkspace(row ?? (await call<WorkspaceRow>(this.owner, "ensure_workspace", { p_settings: clean(this.starter) })));
  }
  async updateSettings(settings: Settings) {
    await call(this.owner, "update_settings", { p_settings: clean(settings) });
  }

  async listProposals() {
    const rows = await readAll<ProposalRow>("id", () => this.owner.from("proposals").select("*", { count: "exact" }));
    return newestFirst(rows, (r) => r.updated_at).map(toProposal);
  }
  async getProposal(id: string) {
    if (!isUuid(id)) return null;
    const [row] = await read<ProposalRow>(this.owner.from("proposals").select("*").eq("id", id));
    return row ? toProposal(row) : null;
  }
  async createProposal(input: { content: ProposalContent; copiedFrom?: string }) {
    return toProposal(await call<ProposalRow>(this.owner, "create_proposal", clean({ p_content: input.content, p_copied_from: input.copiedFrom ?? null })));
  }

  private async writeDraft(name: "save_draft" | "open_revision", id: string, content: ProposalContent, revision: number): Promise<SaveResult> {
    if (!isUuid(id)) return { ok: false, reason: "not_found" };
    if (!isRevision(revision)) return { ok: false, reason: "conflict" };
    const result = await call<SaveResult>(this.owner, name, { p_id: id, p_content: clean(content), p_expected_revision: revision });
    return result.ok ? { ...result, savedAt: iso(result.savedAt) } : result;
  }
  saveDraft(id: string, content: ProposalContent, expectedRevision: number) {
    return this.writeDraft("save_draft", id, content, expectedRevision);
  }
  openRevision(id: string, content: ProposalContent, expectedRevision: number) {
    return this.writeDraft("open_revision", id, content, expectedRevision);
  }

  async setArchived(id: string, archived: boolean) {
    return isUuid(id) && call<boolean>(this.owner, "set_archived", { p_id: id, p_archived: archived });
  }
  async deleteProposal(id: string) {
    return isUuid(id) ? call<"deleted" | "has_acceptance" | "not_found">(this.owner, "delete_proposal", { p_id: id }) : "not_found";
  }
  async replaceShareToken(id: string) {
    return isUuid(id) ? call<string | null>(this.owner, "replace_share_token", { p_id: id }) : null;
  }

  async publish(id: string, expectedRevision: number, frozen: PublishInput): Promise<PublishResult> {
    if (!isUuid(id)) return { ok: false, reason: "not_found" };
    if (!isRevision(expectedRevision)) return { ok: false, reason: "conflict" };
    const result = await call<{ ok: true; version: VersionRow; revision: number } | Extract<PublishResult, { ok: false }>>(this.service, "publish", {
      p_owner: this.ownerId,
      p_id: id,
      p_expected_revision: expectedRevision,
      p_studio: clean(frozen.studio),
      p_suggested_total_minor: frozen.suggestedTotalMinor,
      p_full_total_minor: frozen.fullTotalMinor,
    });
    return result.ok ? { ...result, version: toVersion(result.version) } : result;
  }

  async listVersions(proposalId: string) {
    if (!isUuid(proposalId)) return [];
    const rows = await readAll<VersionRow>("number", () => this.owner.from("proposal_versions").select("*", { count: "exact" }).eq("proposal_id", proposalId));
    return rows.reverse().map(toVersion);
  }
  async getVersion(id: string) {
    if (!isUuid(id)) return null;
    const [row] = await read<VersionRow>(this.owner.from("proposal_versions").select("*").eq("id", id));
    return row ? toVersion(row) : null;
  }
  async getVersions(ids: string[]) {
    const wanted = [...new Set(ids)];
    // The ids go in the URL, so they are sent in batches that keep it short.
    const batches = Array.from({ length: Math.ceil(wanted.length / 100) }, (_, i) => wanted.slice(i * 100, (i + 1) * 100));
    return (await Promise.all(batches.map((batch) => read<VersionRow>(this.owner.from("proposal_versions").select("*").in("id", batch))))).flat().map(toVersion);
  }

  async listAcceptances(proposalId?: string) {
    if (proposalId !== undefined && !isUuid(proposalId)) return [];
    const rows = await readAll<AcceptanceRow>("id", () => {
      const query = this.owner.from("acceptances").select("*", { count: "exact" });
      return proposalId ? query.eq("proposal_id", proposalId) : query;
    });
    return newestFirst(rows, (r) => r.accepted_at).map(toAcceptance);
  }
  async listConfigurations(proposalId: string): Promise<ConfigurationRecord[]> {
    if (!isUuid(proposalId)) return [];
    const rows = await readAll<ConfigurationRow>("seq", () => this.owner.from("configurations").select("*", { count: "exact" }).eq("proposal_id", proposalId));
    return rows.reverse().map((r) => ({
      id: r.id,
      proposalId: r.proposal_id,
      versionId: r.version_id,
      versionNumber: r.version_number,
      clientName: r.client_name,
      message: r.message,
      snapshot: r.snapshot,
      createdAt: iso(r.created_at),
    }));
  }
  async listActivity({ proposalId, limit }: { proposalId?: string; limit: number }): Promise<ActivityRecord[]> {
    if (proposalId !== undefined && !isUuid(proposalId)) return [];
    const query = this.owner.from("activity").select("*, proposal:proposals!inner(title:draft->>title)");
    const rows = await read<ActivityRow>((proposalId ? query.eq("proposal_id", proposalId) : query).order("id", { ascending: false }).limit(limit));
    return rows.map((r) => ({
      id: String(r.id),
      proposalId: r.proposal_id,
      proposalTitle: r.proposal.title ?? "",
      type: r.type,
      detail: r.detail,
      createdAt: iso(r.created_at),
    }));
  }
}

/** Someone with a share link has no account, so the server acts for them. The secret key can run these functions and read no tables. */
export class SupabaseClientRepository implements ClientRepository {
  constructor(private readonly service: SupabaseClient) {}

  async openLink(token: string, versionId?: string): Promise<OpenedLink | null> {
    if (versionId !== undefined && !isUuid(versionId)) return null;
    const link = await call<{ proposal: ProposalRow; version: VersionRow; acceptance: AcceptanceRow | null } | null>(this.service, "open_link", {
      p_token: clean(token),
      p_version_id: versionId ?? null,
    });
    return link && { proposal: toProposal(link.proposal), version: toVersion(link.version), acceptance: link.acceptance && toAcceptance(link.acceptance) };
  }
  async recordView(token: string, versionId: string) {
    if (isUuid(versionId)) await call(this.service, "record_view", { p_token: clean(token), p_version_id: versionId });
  }

  private async decide<T extends DecisionResult | { ok: false; reason: "limit" }>(name: string, target: DecisionTarget, rest: Record<string, unknown>): Promise<T> {
    if (!isUuid(target.versionId)) return { ok: false, reason: "stale" } as T;
    const result = await call<T>(this.service, name, clean({ p_token: target.token, p_version_id: target.versionId, p_today: target.today, ...rest }));
    return result.ok ? { ...result, at: iso(result.at) } : result;
  }
  accept(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string }) {
    return this.decide<DecisionResult>("accept_proposal", input, { p_client_name: input.clientName, p_snapshot: input.snapshot });
  }
  decline(input: DecisionTarget & { clientName: string; reason: string }) {
    return this.decide<DecisionResult>("decline_proposal", input, { p_client_name: input.clientName, p_reason: input.reason });
  }
  addConfiguration(input: DecisionTarget & { snapshot: AcceptanceSnapshot; clientName: string; message: string }) {
    return this.decide<DecisionResult | { ok: false; reason: "limit" }>("add_configuration", input, {
      p_client_name: input.clientName,
      p_message: input.message,
      p_snapshot: input.snapshot,
    });
  }
}

type Reply = PromiseLike<{ data: unknown; error: { message: string; code?: string } | null; count?: number | null }>;

/** The message names the failure only. Postgres `details` can quote the row, so they are left out of logs. */
async function unwrap<T>(what: string, reply: Reply): Promise<T> {
  const { data, error } = await reply;
  if (error) throw new Error(`Supabase could not ${what}: ${error.message}${error.code ? ` (${error.code})` : ""}`);
  return data as T;
}
const read = <T,>(reply: Reply) => unwrap<T[]>("read", reply);
const call = <T = void>(client: SupabaseClient, name: string, args: Record<string, unknown>) => unwrap<T>(`run ${name}`, client.rpc(name, args));

interface Listing extends Reply {
  gt(column: string, value: unknown): Listing;
  order(column: string): Listing;
}
/**
 * The API silently cuts long lists off at the project's row limit, 1000 by default. The count says
 * how many there really are, so keep asking until they have all arrived. Pages follow a unique key
 * that never changes, so a row that is edited meanwhile is neither repeated nor skipped.
 */
async function readAll<T>(key: keyof T & string, list: () => PromiseLike<unknown>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const last = rows.at(-1);
    const query = (list() as unknown as Listing).order(key);
    const reply = await (last ? query.gt(key, last[key]) : query);
    const next = await read<T>(Promise.resolve(reply));
    rows.push(...next);
    if (next.length === 0 || next.length >= (reply.count ?? 0)) return rows;
  }
}

/** Compares every digit Postgres sent. A Date would drop the microseconds. */
const newestFirst = <T,>(rows: T[], at: (row: T) => string): T[] => {
  const key = (row: T) => at(row).slice(0, 19) + (/\.(\d+)/.exec(at(row))?.[1] ?? "").padEnd(6, "0");
  return rows.map((row) => [key(row), row] as const).sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([, row]) => row);
};

const isUuid = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const isRevision = (n: number) => Number.isInteger(n) && n > 0 && n < 2 ** 31;
const iso = (at: string) => new Date(at).toISOString();

/** Postgres text cannot hold a NUL or half of a surrogate pair. Both become the replacement character, so lengths stay the same. */
function clean<T>(value: T): T {
  if (typeof value === "string") return value.toWellFormed().replaceAll("\0", "\uFFFD") as T;
  if (Array.isArray(value)) return value.map(clean) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])) as T;
  return value;
}

interface WorkspaceRow {
  id: string;
  settings: Settings;
  updated_at: string;
}
interface ProposalRow {
  id: string;
  workspace_id: string;
  status: StoredStatus;
  share_token: string;
  archived_at: string | null;
  draft: ProposalContent;
  revision: number;
  draft_dirty: boolean;
  revision_open: boolean;
  current_version_id: string | null;
  created_at: string;
  updated_at: string;
}
interface VersionRow {
  id: string;
  proposal_id: string;
  number: number;
  content: ProposalContent;
  studio: Studio;
  suggested_total_minor: number;
  full_total_minor: number;
  published_at: string;
}
interface AcceptanceRow {
  id: string;
  proposal_id: string;
  version_id: string;
  version_number: number;
  client_name: string;
  snapshot: AcceptanceSnapshot;
  accepted_at: string;
}
interface ConfigurationRow extends Omit<AcceptanceRow, "accepted_at"> {
  seq: number;
  message: string;
  created_at: string;
}
interface ActivityRow {
  id: number;
  proposal_id: string;
  proposal: { title: string | null };
  type: ActivityType;
  detail: string;
  created_at: string;
}

const toWorkspace = (r: WorkspaceRow): WorkspaceRecord => ({ id: r.id, settings: r.settings, updatedAt: iso(r.updated_at) });

const toProposal = (r: ProposalRow): ProposalRecord => ({
  id: r.id,
  workspaceId: r.workspace_id,
  status: r.status,
  shareToken: r.share_token,
  isDemo: false,
  archivedAt: r.archived_at && iso(r.archived_at),
  draft: r.draft,
  revision: r.revision,
  draftDirty: r.draft_dirty,
  revisionOpen: r.revision_open,
  currentVersionId: r.current_version_id,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});

const toVersion = (r: VersionRow): VersionRecord => ({
  id: r.id,
  proposalId: r.proposal_id,
  number: r.number,
  content: r.content,
  studio: r.studio,
  suggestedTotalMinor: r.suggested_total_minor,
  fullTotalMinor: r.full_total_minor,
  publishedAt: iso(r.published_at),
});

const toAcceptance = (r: AcceptanceRow): AcceptanceRecord => ({
  id: r.id,
  proposalId: r.proposal_id,
  versionId: r.version_id,
  versionNumber: r.version_number,
  clientName: r.client_name,
  snapshot: r.snapshot,
  acceptedAt: iso(r.accepted_at),
});
