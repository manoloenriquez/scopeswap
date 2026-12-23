import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProposalContent } from "@/domain/schema";
import { todayIn } from "@/domain/timeline";
import { DEMO_SETTINGS, demoToken, resetDemo } from "@/server/demo/seed";
import { ClientService, WorkspaceService } from "@/server/services";
import { snapshotFor } from "@/server/views";
import { SqliteRepository } from "@/server/sqlite/repository";
import { content, item } from "./fixtures";

let dir: string;
let path: string;
let repo: SqliteRepository;
let desk: WorkspaceService;
let client: ClientService;
let now: Date;
const clock = () => now;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scopeswap test ")); // The space is deliberate.
  path = join(dir, "test.db");
  now = new Date("2027-01-10T04:00:00Z");
  repo = new SqliteRepository(path, clock);
  repo.initialize(DEMO_SETTINGS);
  desk = new WorkspaceService(repo, clock);
  client = new ClientService(repo, clock);
});
afterEach(() => {
  repo.close();
  rmSync(dir, { recursive: true, force: true });
});

const sample = (over: Partial<ProposalContent> = {}) =>
  content({ deliverables: [item("a", { required: true, priceMinor: 500_00 }), item("b", { priceMinor: 200_00, suggested: true }), item("c", { dependsOn: ["b"] })], ...over });

async function published(over: Partial<ProposalContent> = {}) {
  const p = await repo.createProposal({ content: sample(over) });
  const result = await desk.publish(p.id, p.revision);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return {
    id: p.id,
    token: p.shareToken,
    versionId: result.version.id,
    revision: result.revision,
    // Read when spread, so it is today unless a test says the page is older.
    get quotedOn() {
      return todayIn(DEMO_SETTINGS.timezone, now);
    },
  };
}
const raw = <T,>(work: (db: DatabaseSync) => T) => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  try {
    return work(db);
  } finally {
    db.close();
  }
};

describe("published versions", () => {
  it("cannot be changed or removed, even with direct SQL", async () => {
    const { versionId } = await published();
    raw((db) => {
      expect(() => db.prepare("UPDATE proposal_versions SET content = '{}' WHERE id = ?").run(versionId)).toThrow(/immutable/);
      expect(() => db.prepare("DELETE FROM proposal_versions WHERE id = ?").run(versionId)).toThrow(/immutable/);
    });
  });

  it("keep their content and branding when the draft and settings change", async () => {
    const { id, token, revision } = await published();
    await desk.saveDraft(id, sample({ title: "Changed" }), revision);
    await desk.updateSettings({ ...DEMO_SETTINGS, businessName: "Renamed" });
    const page = await client.open(token);
    expect(page?.content.title).toBe("Test project");
    expect(page?.studio.businessName).toBe("Habagat Studio");
    expect((await desk.dashboard()).rows[0]?.hasUnpublishedChanges).toBe(true);
  });

  it("are numbered and kept when a new one is published", async () => {
    const { id, versionId, revision } = await published();
    await desk.saveDraft(id, sample({ title: "Second" }), revision);
    const second = await desk.publish(id, revision + 1);
    expect(second.ok && "version" in second && second.version.number).toBe(2);
    expect((await repo.getVersion(versionId))?.content.title).toBe("Test project");
  });

  it("are refused when the draft is invalid", async () => {
    const p = await repo.createProposal({ content: sample({ deliverables: [item("x", { dependsOn: ["y"] }), item("y", { dependsOn: ["x"] })] }) });
    expect(await desk.publish(p.id, p.revision)).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("accepting", () => {
  it("stores a server-priced snapshot and locks the proposal", async () => {
    const p = await published();
    const result = await client.accept({ ...p, ids: ["b", "a"], clientName: "Ana Reyes" });
    expect(result.ok).toBe(true);
    const detail = (await desk.detail(p.id))!;
    expect(detail.status).toBe("accepted");
    expect(detail.locked).toBe(true);
    expect(detail.acceptances[0]).toMatchObject({ clientName: "Ana Reyes", acceptedAt: now.toISOString() });
    expect(detail.acceptances[0]!.snapshot).toMatchObject({ selectedIds: ["a", "b"], totalMinor: 700_00 });
    expect(await desk.saveDraft(p.id, sample(), detail.proposal.revision)).toEqual({ ok: false, reason: "locked" });
    expect(await desk.publish(p.id, detail.proposal.revision)).toMatchObject({ ok: false, reason: "locked" });
  });

  it("rejects a stale version", async () => {
    const p = await published();
    await desk.saveDraft(p.id, sample({ title: "Second" }), p.revision);
    await desk.publish(p.id, p.revision + 1);
    expect(await client.accept({ ...p, ids: ["a"], clientName: "Ana" })).toEqual({ ok: false, reason: "stale" });
    expect(await client.decline({ ...p, clientName: "Ana", reason: "" })).toEqual({ ok: false, reason: "stale" });
    expect(await client.isCurrent(p.token, p.versionId, "viewed", p.quotedOn)).toBe(false);
    expect((await desk.detail(p.id))!.status).toBe("published");
  });

  it("rejects a second acceptance, a declined proposal and tampered selections", async () => {
    const p = await published();
    expect(await client.accept({ ...p, ids: ["a", "c"], clientName: "Ana" })).toEqual({ ok: false, reason: "invalid_selection" });
    expect(await client.accept({ ...p, ids: [], clientName: "Ana" })).toEqual({ ok: false, reason: "invalid_selection" });
    const both = await Promise.all([1, 2].map(() => client.accept({ ...p, ids: ["a"], clientName: "Ana" })));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toEqual({ ok: false, reason: "accepted" });

    const other = await published();
    await client.decline({ ...other, clientName: "Ana", reason: "Later" });
    expect(await client.accept({ ...other, ids: ["a"], clientName: "Ana" })).toEqual({ ok: false, reason: "declined" });
  });

  it("expires at the end of the last day in the studio's timezone", async () => {
    const p = await published({ expiresOn: "2027-01-20" });
    now = new Date("2027-01-20T15:59:00Z"); // 23:59 in Manila
    expect((await client.open(p.token))?.status).toBe("published");
    now = new Date("2027-01-20T16:01:00Z"); // 00:01 the next day
    expect((await client.open(p.token))?.status).toBe("expired");
    expect(await client.accept({ ...p, ids: ["a"], clientName: "Ana" })).toEqual({ ok: false, reason: "expired" });
  });

  it("asks the client to look again when the dates have moved since they opened the page", async () => {
    const p = await published({ startOn: null });
    const { quotedOn } = p;
    now = new Date("2027-01-12T04:00:00Z"); // Tuesday. The page was opened on Sunday and quoted a Monday start.
    const old = { ...p, ids: ["a"], clientName: "Ana", quotedOn };
    expect(await client.accept(old)).toEqual({ ok: false, reason: "rescheduled" });
    expect(await client.sendConfiguration({ ...old, message: "" })).toEqual({ ok: false, reason: "rescheduled" });
    expect(await client.isCurrent(p.token, p.versionId, "published", quotedOn)).toBe(false);
    expect((await client.accept({ ...old, quotedOn: p.quotedOn })).ok).toBe(true);
  });

  it("does not bother the client when the date passed but the schedule did not move", async () => {
    const p = await published({ startOn: "2027-03-01" });
    const { quotedOn } = p;
    now = new Date("2027-01-12T04:00:00Z");
    expect(await client.isCurrent(p.token, p.versionId, "published", quotedOn)).toBe(true);
    expect((await client.accept({ ...p, ids: ["a"], clientName: "Ana", quotedOn })).ok).toBe(true);
  });

  it("keeps the studio's unpublished changes, out of the client's sight", async () => {
    const p = await published();
    await desk.saveDraft(p.id, sample({ title: "Phase two", internalNotes: "Ask about retainers" }), p.revision);
    await client.accept({ ...p, ids: ["a"], clientName: "Ana" });

    const detail = (await desk.detail(p.id))!;
    expect(detail).toMatchObject({ locked: true, proposal: { draftDirty: true, draft: { title: "Phase two", internalNotes: "Ask about retainers" } } });
    expect((await desk.dashboard()).rows.find((r) => r.id === p.id)!.title).toBe("Test project");
    expect((await client.open(p.token))!.content.title).toBe("Test project");
    expect(await desk.saveDraft(p.id, sample(), detail.proposal.revision)).toEqual({ ok: false, reason: "locked" });

    expect((await desk.openRevision(p.id, { keepDraft: true })).ok).toBe(true);
    const reopened = (await desk.detail(p.id))!;
    expect(reopened).toMatchObject({ locked: false, proposal: { draft: { title: "Phase two" } } });
    expect((await client.open(p.token))!.acceptance?.clientName).toBe("Ana");
  });

  it("cannot be edited or deleted afterwards", async () => {
    const p = await published();
    await client.accept({ ...p, ids: ["a"], clientName: "Ana" });
    raw((db) => {
      expect(() => db.exec("UPDATE acceptances SET client_name = 'Someone else'")).toThrow(/immutable/);
      expect(() => db.exec("DELETE FROM acceptances")).toThrow(/immutable/);
      expect(() => db.prepare("DELETE FROM proposals WHERE id = ?").run(p.id)).toThrow();
    });
    expect(await desk.delete(p.id)).toBe("has_acceptance");
  });
});

describe("revisions", () => {
  it("keep the accepted version live until the new one is published", async () => {
    const p = await published();
    await client.accept({ ...p, ids: ["a"], clientName: "Ana" });
    const opened = await desk.openRevision(p.id, {});
    if (!opened.ok) throw new Error(opened.reason);
    expect((await client.open(p.token))?.status).toBe("accepted");
    const saved = await desk.saveDraft(p.id, sample({ title: "Phase two" }), opened.revision);
    if (!saved.ok) throw new Error(saved.reason);
    await desk.publish(p.id, saved.revision);
    const page = (await client.open(p.token))!;
    expect([page.status, page.versionNumber, page.acceptance]).toEqual(["published", 2, null]);
    expect((await desk.detail(p.id))!.acceptances).toHaveLength(1);
  });

  it("can start from what the client asked for", async () => {
    const p = await published();
    await client.sendConfiguration({ ...p, ids: ["a", "b", "c"], clientName: "Ana", message: "With C please" });
    const sent = (await desk.detail(p.id))!.configurations[0]!;
    expect(sent).toMatchObject({ message: "With C please", snapshot: { totalMinor: 800_00 } });
    await desk.openRevision(p.id, { configurationId: sent.id });
    expect((await desk.detail(p.id))!.proposal.draft.deliverables.map((d) => d.suggested)).toEqual([false, true, true]);
  });

  it("do not overwrite newer edits", async () => {
    const p = await published();
    expect((await desk.saveDraft(p.id, sample({ title: "First tab" }), p.revision)).ok).toBe(true);
    expect(await desk.saveDraft(p.id, sample({ title: "Second tab" }), p.revision)).toEqual({ ok: false, reason: "conflict" });
    expect(await repo.openRevision(p.id, sample(), p.revision)).toEqual({ ok: false, reason: "conflict" });
    expect((await repo.getProposal(p.id))!.draft.title).toBe("First tab");
  });
});

describe("public access", () => {
  it("sends the client nothing private", async () => {
    const p = await published();
    await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "A private message" });
    const text = JSON.stringify(await client.open(p.token));
    for (const secret of ["internalNotes", "Margin is thin", "ana@example.com", "A private message", p.id, p.token]) {
      expect(text).not.toContain(secret);
    }
  });

  it("opens nothing for drafts, archived proposals, wrong or replaced links", async () => {
    const draft = await repo.createProposal({ content: sample() });
    expect(await client.open(draft.shareToken)).toBeNull();
    expect(await client.open("nope")).toBeNull();
    const p = await published();
    await desk.setArchived(p.id, true);
    expect(await client.open(p.token)).toBeNull();
    expect(await client.accept({ ...p, ids: ["a"], clientName: "Ana" })).toEqual({ ok: false, reason: "not_found" });
    await desk.setArchived(p.id, false);
    const token = await desk.replaceShareToken(p.id);
    expect(await client.open(p.token)).toBeNull();
    expect((await client.open(token!))?.versionId).toBe(p.versionId);
  });

  it("cannot use one proposal's link to act on another", async () => {
    const mine = await published();
    const theirs = await published();
    expect(await client.accept({ ...mine, versionId: theirs.versionId, ids: ["a"], clientName: "Ana" })).toEqual({ ok: false, reason: "not_found" });
  });

  it("gives every proposal a long random link", async () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 50; i++) tokens.add((await repo.createProposal({ content: sample() })).shareToken);
    expect(tokens.size).toBe(50);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("limits how many configurations a link can send", async () => {
    const p = await published();
    for (let i = 0; i < 20; i++) expect((await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" })).ok).toBe(true);
    expect(await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" })).toEqual({ ok: false, reason: "limit" });
  });
});

describe("views, metrics and storage", () => {
  it("records only the first view of the live version", async () => {
    const p = await published();
    await client.recordView(p.token, "old-version");
    expect((await desk.detail(p.id))!.status).toBe("published");
    await client.recordView(p.token, p.versionId);
    await client.recordView(p.token, p.versionId);
    const detail = (await desk.detail(p.id))!;
    expect(detail.status).toBe("viewed");
    expect(detail.activity.filter((a) => a.type === "viewed")).toHaveLength(1);
  });

  it("derives metrics from stored proposals", async () => {
    await repo.createProposal({ content: sample() }); // Draft: not counted.
    const won = await published();
    await client.accept({ ...won, ids: ["a"], clientName: "Ana" });
    const lost = await published();
    await client.decline({ ...lost, clientName: "Ana", reason: "" });
    await published({ currency: "USD" });
    const archived = await published();
    await desk.setArchived(archived.id, true);
    const { metrics } = await desk.dashboard();
    expect(metrics.proposed).toEqual([{ currency: "PHP", amountMinor: 1200_00 }, { currency: "USD", amountMinor: 700_00 }]);
    expect(metrics.accepted).toEqual([{ currency: "PHP", amountMinor: 500_00 }]);
    expect(metrics).toMatchObject({ acceptanceRate: 0.5, awaitingCount: 1, acceptedCount: 1 });
  });

  it("survives closing and reopening the database", async () => {
    const p = await published();
    await client.accept({ ...p, ids: ["a", "b"], clientName: "Ana" });
    repo.close();
    repo = new SqliteRepository(path, clock);
    expect(repo.initialize(DEMO_SETTINGS)).toBe(false);
    expect((await new ClientService(repo, clock).open(p.token))?.acceptance?.snapshot.totalMinor).toBe(700_00);
  });
});

describe("printing", () => {
  it("prints an empty selection as empty, and falls back only when none was named", async () => {
    const p = await published({ deliverables: [item("a", { suggested: true, priceMinor: 500_00 })] });
    const page = (await client.open(p.token))!;
    expect(snapshotFor(page, [])).toMatchObject({ selectedIds: [], totalMinor: 0 });
    expect(snapshotFor(page, null).totalMinor).toBe(500_00);
    expect(snapshotFor(page, ["made-up"]).totalMinor).toBe(500_00);
  });
});

describe("sample data", () => {
  it("stops being public once the owner replaces its link or publishes over it", async () => {
    now = new Date();
    const flagship = async () => (await repo.getProposalByToken((await demoToken(repo, true))!))!;
    await resetDemo(repo);
    expect(await demoToken(repo, false)).toBe((await flagship()).shareToken);
    await desk.replaceShareToken((await flagship()).id);
    expect(await demoToken(repo, false)).toBeNull();
    expect(await demoToken(repo, true)).not.toBeNull();

    await resetDemo(repo);
    const p = await flagship();
    await desk.saveDraft(p.id, sample({ title: "A real client's project" }), p.revision);
    expect((await desk.publish(p.id, p.revision + 1)).ok).toBe(true);
    expect(await demoToken(repo, false)).toBeNull();
    expect(await demoToken(repo, true)).toBe(p.shareToken);
  });

  it("covers every status, passes every rule, and resets without touching your work", async () => {
    now = new Date();
    const mine = await published({ expiresOn: null });
    await resetDemo(repo);
    const first = await desk.dashboard();
    expect(new Set(first.rows.map((r) => r.status))).toEqual(new Set(["draft", "published", "viewed", "accepted", "declined", "expired"]));
    const token = (await demoToken(repo, false))!;
    const flagship = (await client.open(token))!;
    expect(flagship.content.deliverables.length).toBeGreaterThanOrEqual(15);
    expect(flagship.content.currency).toBe("PHP");

    await resetDemo(repo);
    const second = await desk.dashboard();
    expect(second.rows).toHaveLength(first.rows.length);
    expect(second.rows.some((r) => r.id === mine.id)).toBe(true);
    raw((db) => expect(() => db.exec("DELETE FROM acceptances")).toThrow(/immutable/));
  });
});
