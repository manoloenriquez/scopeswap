import { isDeepStrictEqual } from "node:util";
import { priceSelection } from "@/domain/pricing";
import { checkPublishable, type PublishIssue } from "@/domain/publish-checks";
import { proposalContentSchema, settingsSchema, type Currency, type ProposalContent, type Settings, type Status, type Studio } from "@/domain/schema";
import { canonical, suggestedSelection, validateSelection } from "@/domain/selection";
import { addDays, scheduleSelection, todayIn } from "@/domain/timeline";
import type { ActivityRecord, AcceptanceRecord, ConfigurationRecord, ProposalRecord, VersionRecord } from "./records";
import { isImage } from "./logo";
import type { ClientRepository, DecisionFailure, SaveResult, WorkspaceRepository } from "./repository";
import { buildSnapshot, effectiveStatus, toPublicProposal, type PublicProposal } from "./views";

export interface ProposalRow {
  id: string;
  title: string;
  client: string;
  status: Status;
  archived: boolean;
  isDemo: boolean;
  currency: Currency;
  /** Accepted total, or the suggested total of the current version, or of the draft. */
  valueMinor: number;
  fullMinor: number;
  itemCount: number;
  versionNumber: number | null;
  hasUnpublishedChanges: boolean;
  /** An accepted version exists, so the proposal can be archived but not deleted. */
  hasAcceptance: boolean;
  expiresOn: string | null;
  updatedAt: string;
  shareToken: string | null;
}

export interface Metrics {
  proposed: { currency: Currency; amountMinor: number }[];
  accepted: { currency: Currency; amountMinor: number }[];
  acceptedCount: number;
  proposedCount: number;
  decidedCount: number;
  /** Null until something has been decided. */
  acceptanceRate: number | null;
  awaitingCount: number;
}

export interface ProposalDetail {
  proposal: ProposalRecord;
  status: Status;
  locked: boolean;
  current: VersionRecord | null;
  versions: VersionRecord[];
  acceptances: AcceptanceRecord[];
  configurations: ConfigurationRecord[];
  activity: ActivityRecord[];
  issues: PublishIssue[];
  today: string;
}

export const studioOf = (s: Settings): Studio => ({
  businessName: s.businessName,
  ownerName: s.ownerName,
  ownerRole: s.ownerRole,
  email: s.email,
  location: s.location,
  accentColor: s.accentColor,
  logoDataUrl: s.logoDataUrl,
  timezone: s.timezone,
});

const totals = (content: ProposalContent) => ({
  suggestedTotalMinor: priceSelection(content, suggestedSelection(content).ids).totalMinor,
  fullTotalMinor: largestTotal(content),
});

/**
 * An upper bound on the price, shown as "up to": everything outside choice groups plus the
 * dearest option of each group. Dependencies between rival options can put it out of reach.
 */
function largestTotal(content: ProposalContent): number {
  const groups = new Set(content.choiceGroups.map((g) => g.id));
  const dearest = new Map<string, { id: string; priceMinor: number }>();
  const ids: string[] = [];
  for (const d of content.deliverables) {
    if (!d.choiceGroupId || !groups.has(d.choiceGroupId)) ids.push(d.id);
    else if (d.priceMinor >= (dearest.get(d.choiceGroupId)?.priceMinor ?? 0)) dearest.set(d.choiceGroupId, d);
  }
  return priceSelection(content, [...ids, ...[...dearest.values()].map((d) => d.id)]).totalMinor;
}

/** Accepted, with no revision under way. Any draft that differs from the version is kept but frozen. */
const isLocked = (p: ProposalRecord) => p.status === "accepted" && !p.revisionOpen;

/** Private operations. Only reachable through `openWorkspace`, which checks access first. */
export class WorkspaceService {
  constructor(
    private readonly repo: WorkspaceRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async settings(): Promise<Settings> {
    return (await this.repo.getWorkspace()).settings;
  }
  async updateSettings(settings: Settings) {
    await this.repo.updateSettings(settings);
  }
  private today(settings: Settings) {
    return todayIn(settings.timezone, this.now());
  }

  async dashboard(): Promise<{ rows: ProposalRow[]; metrics: Metrics; activity: ActivityRecord[]; settings: Settings; today: string }> {
    const [settings, proposals, acceptances, activity] = await Promise.all([
      this.settings(),
      this.repo.listProposals(),
      this.repo.listAcceptances(),
      this.repo.listActivity({ limit: 12 }),
    ]);
    const today = this.today(settings);
    const live = await this.repo.getVersions(proposals.flatMap((p) => p.currentVersionId ?? []));
    const versions = new Map(live.map((v) => [v.id, v]));
    const rows = proposals.flatMap((p): ProposalRow[] => {
      const version = p.currentVersionId ? versions.get(p.currentVersionId) : null;
      // A live version can't be missing while its proposal exists, so this one was deleted a moment ago.
      if (version === undefined) return [];
      const content = version?.content ?? p.draft;
      const accepted = p.status === "accepted" ? acceptances.find((a) => a.versionId === p.currentVersionId) : undefined;
      const total = version ?? totals(p.draft);
      return [{
        id: p.id,
        title: (isLocked(p) ? "" : p.draft.title) || content.title,
        client: content.client.company || content.client.name,
        status: effectiveStatus(p, version, version ? todayIn(version.studio.timezone, this.now()) : today),
        archived: p.archivedAt !== null,
        isDemo: p.isDemo,
        currency: content.currency,
        valueMinor: accepted?.snapshot.totalMinor ?? total.suggestedTotalMinor,
        fullMinor: total.fullTotalMinor,
        itemCount: content.deliverables.length,
        versionNumber: version?.number ?? null,
        hasUnpublishedChanges: version !== null && p.draftDirty,
        hasAcceptance: acceptances.some((a) => a.proposalId === p.id),
        expiresOn: content.expiresOn,
        updatedAt: p.updatedAt,
        shareToken: version ? p.shareToken : null,
      }];
    });
    return { rows, metrics: computeMetrics(rows, settings.defaultCurrency), activity, settings, today };
  }

  async detail(id: string): Promise<ProposalDetail | null> {
    const proposal = await this.repo.getProposal(id);
    if (!proposal) return null;
    const [settings, versions, acceptances, configurations, activity] = await Promise.all([
      this.settings(),
      this.repo.listVersions(id),
      this.repo.listAcceptances(id),
      this.repo.listConfigurations(id),
      this.repo.listActivity({ proposalId: id, limit: 60 }),
    ]);
    const today = this.today(settings);
    const current = versions.find((v) => v.id === proposal.currentVersionId) ?? null;
    return {
      proposal,
      status: effectiveStatus(proposal, current, current ? todayIn(current.studio.timezone, this.now()) : today),
      locked: isLocked(proposal),
      current,
      versions,
      acceptances,
      configurations,
      activity,
      issues: checkPublishable(proposal.draft, today),
      today,
    };
  }

  /** The draft exactly as a client would receive it. */
  async previewDraft(id: string): Promise<PublicProposal | null> {
    const proposal = await this.repo.getProposal(id);
    if (!proposal) return null;
    const settings = await this.settings();
    return this.asPreview(proposal, proposal.draft, studioOf(settings), 0, this.today(settings));
  }
  async previewVersion(id: string, number: number): Promise<PublicProposal | null> {
    const proposal = await this.repo.getProposal(id);
    const version = proposal && (await this.repo.listVersions(id)).find((v) => v.number === number);
    if (!proposal || !version) return null;
    const acceptance = (await this.repo.listAcceptances(id)).find((a) => a.versionId === version.id) ?? null;
    const today = todayIn(version.studio.timezone, this.now());
    return toPublicProposal({ ...proposal, status: acceptance ? "accepted" : "published" }, version, acceptance, today);
  }
  private asPreview(proposal: ProposalRecord, content: ProposalContent, studio: Studio, number: number, today: string): PublicProposal {
    const version: VersionRecord = {
      id: "draft", proposalId: proposal.id, number, content, studio, suggestedTotalMinor: 0, fullTotalMinor: 0, publishedAt: proposal.updatedAt,
    };
    const preview = toPublicProposal({ ...proposal, status: "published" }, version, null, today);
    return { ...preview, status: "published" };
  }

  async create(input: { title: string; client: string; currency: Currency }): Promise<string> {
    const settings = await this.settings();
    const content = blankProposal(settings, this.today(settings));
    content.title = input.title;
    content.client.company = input.client;
    content.currency = input.currency;
    return (await this.repo.createProposal({ content })).id;
  }

  async duplicate(id: string): Promise<string | null> {
    const source = await this.repo.getProposal(id);
    if (!source) return null;
    const settings = await this.settings();
    const today = this.today(settings);
    const accepted = isLocked(source) && source.currentVersionId ? await this.repo.getVersion(source.currentVersionId) : null;
    const original = accepted?.content ?? source.draft;
    const content: ProposalContent = {
      ...original,
      title: `${original.title} (copy)`.slice(0, 200),
      expiresOn: original.expiresOn && addDays(today, 30),
      startOn: original.startOn && original.startOn < today ? null : original.startOn,
    };
    return (await this.repo.createProposal({ content, copiedFrom: original.title })).id;
  }

  saveDraft(id: string, content: ProposalContent, expectedRevision: number) {
    return this.repo.saveDraft(id, content, expectedRevision);
  }

  async publish(id: string, expectedRevision: number) {
    const proposal = await this.repo.getProposal(id);
    if (!proposal) return { ok: false as const, reason: "not_found" as const };
    if (proposal.revision !== expectedRevision) return { ok: false as const, reason: "conflict" as const };
    const settings = await this.settings();
    // A store may accept writes that never passed through this app. Clients only ever see checked
    // documents: this one is parsed here, and `expectedRevision` makes it the one that is frozen.
    // It must equal its parsed form, because fields the schema doesn't know would be published too.
    if (!isDeepStrictEqual(proposalContentSchema.safeParse(proposal.draft).data, proposal.draft) || !settingsSchema.safeParse(settings).success || (settings.logoDataUrl && !isImage(settings.logoDataUrl))) {
      throw new Error("The stored draft or settings are not valid, so they cannot be published.");
    }
    const issues = checkPublishable(proposal.draft, this.today(settings)).filter((i) => i.severity === "error");
    if (issues.length > 0) return { ok: false as const, reason: "invalid" as const, issues };
    return this.repo.publish(id, expectedRevision, { studio: studioOf(settings), ...totals(proposal.draft) });
  }

  /**
   * Starts a revision from the live version, an older version, or a configuration a client
   * sent, whose choices then become the new suggested scope. `keepDraft` instead continues
   * the changes that were unpublished when the client accepted.
   */
  async openRevision(id: string, from: { versionId?: string; configurationId?: string; keepDraft?: boolean }): Promise<SaveResult> {
    const proposal = await this.repo.getProposal(id);
    if (!proposal) return { ok: false, reason: "not_found" };
    if (from.keepDraft) return this.repo.openRevision(id, proposal.draft, proposal.revision);
    let versionId = from.versionId ?? proposal.currentVersionId;
    let chosen: Set<string> | null = null;
    if (from.configurationId) {
      const sent = (await this.repo.listConfigurations(id)).find((c) => c.id === from.configurationId);
      if (!sent) return { ok: false, reason: "not_found" };
      versionId = sent.versionId;
      chosen = new Set(sent.snapshot.selectedIds);
    }
    const version = versionId ? await this.repo.getVersion(versionId) : null;
    if (!version || version.proposalId !== id) return { ok: false, reason: "not_found" };
    const content: ProposalContent = chosen
      ? { ...version.content, deliverables: version.content.deliverables.map((d) => ({ ...d, suggested: !d.required && chosen.has(d.id) })) }
      : version.content;
    return this.repo.openRevision(id, content, proposal.revision);
  }

  setArchived(id: string, archived: boolean) {
    return this.repo.setArchived(id, archived);
  }
  delete(id: string) {
    return this.repo.deleteProposal(id);
  }
  replaceShareToken(id: string) {
    return this.repo.replaceShareToken(id);
  }
}

export function computeMetrics(rows: readonly ProposalRow[], defaultCurrency: Currency): Metrics {
  const live = rows.filter((r) => !r.archived && r.status !== "draft");
  const accepted = live.filter((r) => r.status === "accepted");
  const decided = live.filter((r) => r.status === "accepted" || r.status === "declined" || r.status === "expired");
  const sum = (items: readonly ProposalRow[]) => {
    const byCurrency = new Map<Currency, number>([[defaultCurrency, 0]]);
    for (const r of items) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.valueMinor);
    return [...byCurrency].map(([currency, amountMinor]) => ({ currency, amountMinor }));
  };
  return {
    proposed: sum(live),
    accepted: sum(accepted),
    acceptedCount: accepted.length,
    proposedCount: live.length,
    decidedCount: decided.length,
    acceptanceRate: decided.length ? accepted.length / decided.length : null,
    awaitingCount: live.filter((r) => r.status === "published" || r.status === "viewed").length,
  };
}

export function blankProposal(settings: Settings, today: string): ProposalContent {
  return {
    title: "",
    client: { name: "", company: "", email: "" },
    intro: "",
    description: "",
    currency: settings.defaultCurrency,
    expiresOn: addDays(today, 30),
    startOn: null,
    capacityHoursPerWeek: settings.capacityHoursPerWeek,
    bufferPercent: 15,
    categories: [{ id: "scope", name: "Project scope", description: "" }],
    choiceGroups: [],
    deliverables: [],
    milestones: [
      { id: "kickoff", title: "Kickoff", description: "Reserves the schedule and starts the work.", shareBp: 5000, progressBp: 0 },
      { id: "delivery", title: "Delivery", description: "Due when the project is handed over.", shareBp: 5000, progressBp: 10_000 },
    ],
    discounts: [],
    paymentTerms: settings.defaultTerms,
    notes: "",
    internalNotes: "",
  };
}

export type ClientFailure = DecisionFailure | "limit" | "invalid_selection" | "rescheduled";
export type ClientResult = { ok: true; at: string } | { ok: false; reason: ClientFailure };

/** Every date in a quote follows from its start, so two quotes with the same start agree. */
const startOf = (content: Pick<ProposalContent, "deliverables" | "capacityHoursPerWeek" | "bufferPercent" | "startOn">, day: string) =>
  scheduleSelection(content, [], day).startOn;

/** What someone holding a share link can do. Every method takes the token, never a proposal id. */
export class ClientService {
  constructor(
    private readonly repo: ClientRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async open(token: string): Promise<PublicProposal | null> {
    const link = await this.repo.openLink(token);
    if (!link || (link.proposal.archivedAt && link.proposal.status !== "accepted")) return null;
    const { proposal, version, acceptance } = link;
    return toPublicProposal(proposal, version, acceptance, todayIn(version.studio.timezone, this.now()));
  }

  recordView(token: string, versionId: string) {
    return this.repo.recordView(token, versionId);
  }

  /** Whether the page a client has open still shows the live version, status and dates. */
  async isCurrent(token: string, versionId: string, status: Status, quotedOn: string): Promise<boolean> {
    const live = await this.open(token);
    if (!live || live.versionId !== versionId) return false;
    if (startOf(live.content, quotedOn) !== startOf(live.content, live.today)) return false;
    const open = (s: Status) => s === "published" || s === "viewed";
    return live.status === status || (open(live.status) && open(status));
  }

  /**
   * Takes ids only. Validity, price and dates are recomputed here from the stored version,
   * so a tampered request can choose a different valid scope but never a different price.
   * `quotedOn` is the date the client's page was working from. If the schedule has moved
   * since, they are asked to look again instead of agreeing to dates they never saw.
   */
  private async prepare(token: string, versionId: string, ids: string[], quotedOn: string) {
    const version = (await this.repo.openLink(token, versionId))?.version;
    if (!version) return { ok: false as const, reason: "not_found" as const };
    if (validateSelection(version.content, ids).length > 0) return { ok: false as const, reason: "invalid_selection" as const };
    const today = todayIn(version.studio.timezone, this.now());
    if (startOf(version.content, quotedOn) !== startOf(version.content, today)) return { ok: false as const, reason: "rescheduled" as const };
    return { ok: true as const, today, snapshot: buildSnapshot(version.content, canonical(version.content, ids), today) };
  }

  async accept(input: { token: string; versionId: string; ids: string[]; clientName: string; quotedOn: string }): Promise<ClientResult> {
    const ready = await this.prepare(input.token, input.versionId, input.ids, input.quotedOn);
    if (!ready.ok) return ready;
    return this.repo.accept({ token: input.token, versionId: input.versionId, clientName: input.clientName, today: ready.today, snapshot: ready.snapshot });
  }

  async sendConfiguration(input: { token: string; versionId: string; ids: string[]; clientName: string; message: string; quotedOn: string }): Promise<ClientResult> {
    const ready = await this.prepare(input.token, input.versionId, input.ids, input.quotedOn);
    if (!ready.ok) return ready;
    const { token, versionId, clientName, message } = input;
    return this.repo.addConfiguration({ token, versionId, clientName, message, today: ready.today, snapshot: ready.snapshot });
  }

  async decline(input: { token: string; versionId: string; clientName: string; reason: string }): Promise<ClientResult> {
    const version = (await this.repo.openLink(input.token, input.versionId))?.version;
    if (!version) return { ok: false, reason: "not_found" };
    return this.repo.decline({ ...input, today: todayIn(version.studio.timezone, this.now()) });
  }
}
