import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProposalContent } from "@/domain/schema";
import { todayIn } from "@/domain/timeline";
import { DEMO_SETTINGS, demoToken, resetDemo } from "@/server/demo/seed";
import { ClientService, WorkspaceService } from "@/server/services";
import { SqliteRepository } from "@/server/sqlite/repository";
import { sample, storeContract } from "../contract/store";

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

storeContract("SQLite", async (clock) => {
  const repo = new SqliteRepository(":memory:", clock);
  repo.initialize(DEMO_SETTINGS);
  return { workspace: repo, client: repo, close: () => repo.close() };
});

describe("published versions and acceptances", () => {
  it("cannot be changed or removed, even with direct SQL", async () => {
    const { versionId } = await published();
    raw((db) => {
      expect(() => db.prepare("UPDATE proposal_versions SET content = '{}' WHERE id = ?").run(versionId)).toThrow(/immutable/);
      expect(() => db.prepare("DELETE FROM proposal_versions WHERE id = ?").run(versionId)).toThrow(/immutable/);
    });
  });

  it("cannot be edited or deleted once accepted", async () => {
    const p = await published();
    await client.accept({ ...p, ids: ["a"], clientName: "Ana" });
    raw((db) => {
      expect(() => db.exec("UPDATE acceptances SET client_name = 'Someone else'")).toThrow(/immutable/);
      expect(() => db.exec("DELETE FROM acceptances")).toThrow(/immutable/);
      expect(() => db.prepare("DELETE FROM proposals WHERE id = ?").run(p.id)).toThrow();
    });
  });
});

describe("the database file", () => {
  it("survives closing and reopening the database", async () => {
    const p = await published();
    await client.accept({ ...p, ids: ["a", "b"], clientName: "Ana" });
    repo.close();
    repo = new SqliteRepository(path, clock);
    expect(repo.initialize(DEMO_SETTINGS)).toBe(false);
    expect((await new ClientService(repo, clock).open(p.token))?.acceptance?.snapshot.totalMinor).toBe(700_00);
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
