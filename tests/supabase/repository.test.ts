import { beforeAll, describe, expect, it } from "vitest";
import type { Settings } from "@/domain/schema";
import { DEMO_SETTINGS } from "@/server/demo/seed";
import { ClientService, WorkspaceService } from "@/server/services";
import { SupabaseClientRepository, SupabaseWorkspaceRepository } from "@/server/supabase/repository";
import { sample } from "../contract/store";
import { asAnonymousUser, asServer, asVisitor, localStack, newAccount } from "./stack";

const stack = localStack();
const clock = () => new Date("2027-01-10T04:00:00Z");
const quotedOn = "2027-01-10";

async function studio(starter: Settings = DEMO_SETTINGS) {
  const urls: string[] = [];
  const hooks: { after?: (url: string) => Promise<void> } = {};
  const spy: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    urls.push(url);
    const reply = await fetch(input, init);
    await hooks.after?.(url);
    return reply;
  };
  const account = await newAccount(stack, spy);
  const repo = new SupabaseWorkspaceRepository(account.client, asServer(stack, spy), account.id, starter);
  const desk = new WorkspaceService(repo, clock);
  await desk.settings();
  const client = new ClientService(new SupabaseClientRepository(asServer(stack, spy)), clock);
  const publish = async () => {
    const p = await repo.createProposal({ content: sample() });
    const result = await desk.publish(p.id, p.revision);
    if (!result.ok) throw new Error(result.reason);
    return { id: p.id, token: p.shareToken, versionId: result.version.id, revision: result.revision, quotedOn };
  };
  return { id: account.id, account: account.client, urls, hooks, repo, desk, client, publish };
}
type StudioDesk = Awaited<ReturnType<typeof studio>>;

describe("one studio and another", () => {
  let mine: StudioDesk;
  let theirs: StudioDesk;
  let target: Awaited<ReturnType<StudioDesk["publish"]>>;
  beforeAll(async () => {
    [mine, theirs] = await Promise.all([studio(), studio()]);
    target = await theirs.publish();
    await theirs.client.sendConfiguration({ ...target, ids: ["a"], clientName: "Ana", message: "Private" });
    await theirs.client.accept({ ...target, ids: ["a"], clientName: "Ana" });
  });

  it("cannot see each other through the app", async () => {
    expect(await mine.desk.detail(target.id)).toBeNull();
    expect(await mine.desk.previewDraft(target.id)).toBeNull();
    expect(await mine.desk.duplicate(target.id)).toBeNull();
    expect(await mine.repo.getVersion(target.versionId)).toBeNull();
    expect(await mine.repo.getVersions([target.versionId])).toEqual([]);
    expect(await mine.repo.listAcceptances(target.id)).toEqual([]);
    expect(await mine.repo.listConfigurations(target.id)).toEqual([]);
    expect(await mine.repo.listActivity({ proposalId: target.id, limit: 10 })).toEqual([]);
    expect(await mine.desk.dashboard()).toMatchObject({ rows: [], activity: [], metrics: { acceptedCount: 0 } });
  });

  it("cannot change each other through the app", async () => {
    const revision = (await theirs.repo.getProposal(target.id))!.revision;
    const gone = { ok: false, reason: "not_found" };
    expect(await mine.repo.saveDraft(target.id, sample(), revision)).toEqual(gone);
    expect(await mine.repo.openRevision(target.id, sample(), revision)).toEqual(gone);
    expect(await mine.repo.publish(target.id, revision, { studio: DEMO_SETTINGS, suggestedTotalMinor: 0, fullTotalMinor: 0 })).toEqual(gone);
    expect(await mine.repo.setArchived(target.id, true)).toBe(false);
    expect(await mine.repo.deleteProposal(target.id)).toBe("not_found");
    expect(await mine.repo.replaceShareToken(target.id)).toBeNull();
    expect((await theirs.repo.getProposal(target.id))!).toMatchObject({ revision, archivedAt: null, shareToken: target.token });
  });

  it("cannot reach each other by calling the API directly", async () => {
    for (const table of ["workspaces", "proposals", "proposal_versions", "configurations", "acceptances", "activity"]) {
      const { data, error } = await mine.account.from(table).select("*");
      expect(error).toBeNull();
      expect(JSON.stringify(data)).not.toContain(target.id);
      expect(JSON.stringify(data)).not.toContain(theirs.id);
    }
  });

  it("get a workspace each, once, even when the first two pages load together", async () => {
    const account = await newAccount(stack);
    const repo = () => new SupabaseWorkspaceRepository(account.client, asServer(stack), account.id, DEMO_SETTINGS);
    const seen = await Promise.all([1, 2, 3].map(() => repo().getWorkspace()));
    expect(new Set(seen.map((w) => w.id)).size).toBe(1);
  });
});

describe("the API without the app in front of it", () => {
  const refused = "42501";

  it("lets an owner read but not write tables, and not run the server's functions", async () => {
    const s = await studio();
    const p = await s.publish();
    for (const table of ["workspaces", "proposals", "proposal_versions", "configurations", "acceptances", "activity"]) {
      expect((await s.account.from(table).insert({})).error?.code, `insert ${table}`).toBe(refused);
      expect((await s.account.from(table).delete().not("id", "is", null)).error?.code, `delete ${table}`).toBe(refused);
    }
    expect((await s.account.from("proposals").update({ status: "accepted" }).eq("id", p.id)).error?.code).toBe(refused);
    const publish = { p_owner: s.id, p_id: p.id, p_expected_revision: p.revision, p_studio: {}, p_suggested_total_minor: 1, p_full_total_minor: 1 };
    expect((await s.account.rpc("publish", publish)).error?.code).toBe(refused);
    expect((await s.account.rpc("open_link", { p_token: p.token })).error?.code).toBe(refused);
    const accept = { p_token: p.token, p_version_id: p.versionId, p_today: quotedOn, p_client_name: "Me", p_snapshot: { totalMinor: 1 } };
    expect((await s.account.rpc("accept_proposal", accept)).error?.code).toBe(refused);
  });

  it("gives visitors and anonymous users nothing", async () => {
    const p = await (await studio()).publish();
    const visitor = asVisitor(stack);
    expect((await visitor.from("proposals").select("*")).error?.code).toBe(refused);
    expect((await visitor.rpc("open_link", { p_token: p.token })).error?.code).toBe(refused);

    const anonymous = asAnonymousUser(stack);
    expect((await anonymous.from("proposals").select("*")).data).toEqual([]);
    expect((await anonymous.rpc("ensure_workspace", { p_settings: {} })).error?.code).toBe(refused);
    expect((await anonymous.rpc("update_settings", { p_settings: {} })).error?.code).toBe(refused);
    expect((await anonymous.rpc("create_proposal", { p_content: {} })).error?.code).toBe(refused);
  });

  it("gives an old anonymous token nothing, even for a user who has since become permanent", async () => {
    const s = await studio();
    const p = await s.publish();
    const before = asAnonymousUser(stack, s.id);
    for (const table of ["workspaces", "proposals", "proposal_versions", "activity"]) expect((await before.from(table).select("*")).data, table).toEqual([]);
    expect((await before.rpc("save_draft", { p_id: p.id, p_content: {}, p_expected_revision: p.revision })).data).toEqual({ ok: false, reason: "not_found" });
    expect((await before.rpc("update_settings", { p_settings: {} })).error?.code).toBe(refused);
  });

  it("doesn't let anyone register", async () => {
    const { data, error } = await asVisitor(stack).auth.signUp({ email: `stranger-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() });
    expect(data.user).toBeNull();
    expect(error?.code).toBe("signup_disabled");
    expect((await asVisitor(stack).auth.signInAnonymously()).error).not.toBeNull();
  });

  it("gives the secret key no tables", async () => {
    for (const table of ["workspaces", "proposals", "proposal_versions", "configurations", "acceptances", "activity"]) {
      expect((await asServer(stack).from(table).select("*").limit(1)).error?.code, table).toBe(refused);
    }
  });

  it("can't smuggle an unchecked draft or profile to a client", async () => {
    const s = await studio();
    const p = await s.repo.createProposal({ content: sample() });
    const broken = { ...sample(), deliverables: [{ ...sample().deliverables[0], priceMinor: -5 }] };
    await s.account.rpc("save_draft", { p_id: p.id, p_content: broken, p_expected_revision: 1 });
    await expect(s.desk.publish(p.id, 2)).rejects.toThrow(/not valid/);
    // Valid, but carrying a field the public page would pass along without knowing it.
    const extra = { ...sample(), deliverables: [{ ...sample().deliverables[0], internalNotes: "Costs half this" }] };
    await s.account.rpc("save_draft", { p_id: p.id, p_content: extra, p_expected_revision: 2 });
    await expect(s.desk.publish(p.id, 3)).rejects.toThrow(/not valid/);
    await s.repo.saveDraft(p.id, sample(), 3);
    await s.account.rpc("update_settings", { p_settings: { ...DEMO_SETTINGS, logoDataUrl: "data:image/svg+xml;base64,PHN2Zz4=" } });
    await expect(s.desk.publish(p.id, 4)).rejects.toThrow(/not valid/);
    expect((await s.repo.getProposal(p.id))!.status).toBe("draft");
  });
});

describe("races", () => {
  it("accept once, whatever arrives together", async () => {
    const s = await studio();
    const p = await s.publish();
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => s.client.accept({ ...p, ids: ["a"], clientName: `Client ${i}` })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual(Array(7).fill({ ok: false, reason: "accepted" }));
    expect(await s.repo.listAcceptances(p.id)).toHaveLength(1);
  });

  it("never let a client accept a version that was just replaced", async () => {
    const s = await studio();
    for (let i = 0; i < 6; i++) {
      const p = await s.publish();
      const [accepted, republished] = await Promise.all([s.client.accept({ ...p, ids: ["a"], clientName: "Ana" }), s.desk.publish(p.id, p.revision)]);
      const { proposal, acceptances } = (await s.desk.detail(p.id))!;
      if (accepted.ok) {
        expect(republished).toMatchObject({ ok: false });
        expect([proposal.status, proposal.currentVersionId, acceptances.length]).toEqual(["accepted", p.versionId, 1]);
      } else {
        expect(accepted.reason).toBe("stale");
        expect(republished.ok).toBe(true);
        expect([proposal.status, acceptances.length]).toEqual(["published", 0]);
      }
    }
  });

  it("save one of two edits made from the same revision", async () => {
    const s = await studio();
    const p = await s.publish();
    const saves = await Promise.all(["One", "Two", "Three"].map((title) => s.desk.saveDraft(p.id, sample({ title }), p.revision)));
    expect(saves.filter((r) => r.ok)).toHaveLength(1);
    expect(saves.filter((r) => !r.ok)).toEqual(Array(2).fill({ ok: false, reason: "conflict" }));
  });

  it("stop at the configuration limit", async () => {
    const s = await studio();
    const p = await s.publish();
    const sent = await Promise.all(Array.from({ length: 24 }, () => s.client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" })));
    expect(sent.filter((r) => r.ok)).toHaveLength(20);
  });
});

describe("the connection", () => {
  it("fetches lists longer than the API's row limit", async () => {
    const s = await studio(); // The local limit is 100 rows.
    for (let i = 0; i < 7; i++) await Promise.all(Array.from({ length: 15 }, () => s.publish()));
    const { rows } = await s.desk.dashboard();
    expect(new Set(rows.map((r) => r.id)).size).toBe(105);
    expect(rows.every((r) => r.versionNumber === 1)).toBe(true);
    expect(rows.map((r) => r.updatedAt)).toEqual(rows.map((r) => r.updatedAt).sort().reverse());

    // Change the last proposal of the list between its two pages. It must appear once, and nothing else twice.
    let pages = 0;
    s.hooks.after = async (url) => {
      if (!url.includes("/proposals?") || ++pages !== 1) return;
      for (const row of rows.slice(-10)) await s.repo.saveDraft(row.id, sample({ title: "Moved" }), 2);
    };
    const during = await s.repo.listProposals();
    expect(pages).toBe(2);
    expect(during).toHaveLength(105);
    expect(new Set(during.map((p) => p.id)).size).toBe(105);
  }, 30_000);

  it("never puts a share token in a URL, where it would be logged", async () => {
    const s = await studio();
    const p = await s.publish();
    await s.client.open(p.token);
    await s.client.recordView(p.token, p.versionId);
    await s.client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" });
    await s.client.accept({ ...p, ids: ["a"], clientName: "Ana" });
    await s.desk.detail(p.id);
    expect(s.urls.length).toBeGreaterThan(8);
    expect(s.urls.filter((u) => u.includes(p.token))).toEqual([]);
  });

  it("stores text Postgres would refuse, at the same length", async () => {
    const s = await studio();
    const p = await s.repo.createProposal({ content: sample({ title: "Cut \ud83d", intro: "a\0b" }) });
    expect((await s.repo.getProposal(p.id))!.draft).toMatchObject({ title: "Cut \ufffd", intro: "a\ufffdb" });
    expect(await s.client.open("a\0b")).toBeNull();
  });

  it("reports an outage as an error, not as missing data", async () => {
    const s = await studio();
    const down: typeof fetch = async () => new Response('{"message":"unavailable"}', { status: 503, headers: { "Content-Type": "application/json" } });
    const client = new ClientService(new SupabaseClientRepository(asServer(stack, down)), clock);
    await expect(client.open((await s.publish()).token)).rejects.toThrow(/could not run open_link: unavailable/);
  });

});
