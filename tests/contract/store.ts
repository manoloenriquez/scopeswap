import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProposalContent } from "@/domain/schema";
import { todayIn } from "@/domain/timeline";
import { DEMO_SETTINGS } from "@/server/demo/seed";
import type { ClientRepository, WorkspaceRepository } from "@/server/repository";
import { ClientService, WorkspaceService } from "@/server/services";
import { snapshotFor } from "@/server/views";
import { content, fixed, item, percent } from "../unit/fixtures";

/** An empty workspace with the sample studio's settings, and the client side of the same store. */
export interface Store {
  workspace: WorkspaceRepository;
  client: ClientRepository;
  close(): void | Promise<void>;
}

export const sample = (over: Partial<ProposalContent> = {}) =>
  content({ deliverables: [item("a", { required: true, priceMinor: 500_00 }), item("b", { priceMinor: 200_00, suggested: true }), item("c", { dependsOn: ["b"] })], ...over });

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/**
 * What the app relies on from any store. Every store must pass all of it, so the two adapters
 * can't drift apart. Tests for one store alone live beside that store's suite.
 */
export function storeContract(name: string, open: (clock: () => Date) => Promise<Store>) {
  describe(name, () => {
    let store: Store;
    let desk: WorkspaceService;
    let client: ClientService;
    let now: Date;
    const clock = () => now;
    const tick = () => (now = new Date(now.getTime() + 1000));

    beforeEach(async () => {
      now = new Date("2027-01-10T04:00:00Z");
      store = await open(clock);
      desk = new WorkspaceService(store.workspace, clock);
      client = new ClientService(store.client, clock);
    });
    afterEach(() => store.close());

    async function published(over: Partial<ProposalContent> = {}) {
      tick();
      const p = await store.workspace.createProposal({ content: sample(over) });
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

    describe("published versions", () => {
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
        expect((await store.workspace.getVersion(versionId))?.content.title).toBe("Test project");
      });

      it("are refused when the draft is invalid", async () => {
        const p = await store.workspace.createProposal({ content: sample({ deliverables: [item("x", { dependsOn: ["y"] }), item("y", { dependsOn: ["x"] })] }) });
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
        expect(detail.acceptances[0]).toMatchObject({ clientName: "Ana Reyes", acceptedAt: expect.stringMatching(ISO) });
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

      it("keeps the record for good", async () => {
        const p = await published();
        await client.accept({ ...p, ids: ["a"], clientName: "Ana" });
        expect(await desk.delete(p.id)).toBe("has_acceptance");
        await desk.setArchived(p.id, true);
        expect((await client.open(p.token))?.acceptance?.clientName).toBe("Ana");
        expect(await client.accept({ ...p, ids: ["a"], clientName: "Ben" })).toEqual({ ok: false, reason: "accepted" });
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
        expect(await store.workspace.openRevision(p.id, sample(), p.revision)).toEqual({ ok: false, reason: "conflict" });
        expect((await store.workspace.getProposal(p.id))!.draft.title).toBe("First tab");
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
        const draft = await store.workspace.createProposal({ content: sample() });
        expect(await client.open(draft.shareToken)).toBeNull();
        expect(await client.open("nope")).toBeNull();
        expect(await client.open("")).toBeNull();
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
        expect(await client.decline({ ...mine, versionId: theirs.versionId, clientName: "Ana", reason: "" })).toEqual({ ok: false, reason: "not_found" });
        expect(await client.decline({ ...mine, versionId: "made-up", clientName: "Ana", reason: "" })).toEqual({ ok: false, reason: "not_found" });
        await client.recordView(mine.token, theirs.versionId);
        expect((await desk.detail(theirs.id))!.status).toBe("published");
      });

      it("gives every proposal a long random link", async () => {
        const tokens = new Set<string>();
        for (let i = 0; i < 50; i++) tokens.add((await store.workspace.createProposal({ content: sample() })).shareToken);
        expect(tokens.size).toBe(50);
        for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
      });

      it("limits how many configurations a link can send", async () => {
        const p = await published();
        for (let i = 0; i < 20; i++) expect((await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" })).ok).toBe(true);
        expect(await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" })).toEqual({ ok: false, reason: "limit" });
      });
    });

    describe("views, metrics and history", () => {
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
        await store.workspace.createProposal({ content: sample() }); // Draft: not counted.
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

    describe("storage", () => {
      it("treats an id that can't exist as not found", async () => {
        for (const id of ["nope", "'; --", crypto.randomUUID()]) {
          expect(await desk.detail(id)).toBeNull();
          expect(await store.workspace.getVersion(id)).toBeNull();
          expect(await desk.saveDraft(id, sample(), 1)).toEqual({ ok: false, reason: "not_found" });
          expect(await desk.publish(id, 1)).toEqual({ ok: false, reason: "not_found" });
          expect(await desk.setArchived(id, true)).toBe(false);
          expect(await desk.delete(id)).toBe("not_found");
          expect(await desk.replaceShareToken(id)).toBeNull();
          expect(await store.client.openLink(id, id)).toBeNull();
        }
      });

      it("refuses a revision that was never issued", async () => {
        const p = await published();
        for (const revision of [0, -1, p.revision + 1, 2 ** 40]) {
          expect(await desk.saveDraft(p.id, sample(), revision)).toEqual({ ok: false, reason: "conflict" });
          expect(await store.workspace.publish(p.id, revision, (await store.workspace.getVersion(p.versionId))!)).toEqual({ ok: false, reason: "conflict" });
        }
      });

      it("returns documents and settings exactly as they were saved", async () => {
        const full = sample({ title: "Tindahan ni Aling Nena 🏪", description: "₱ “quotes” \\ \n\ttabs", discounts: [percent(1250), fixed(99_99)], startOn: null, expiresOn: null });
        const p = await store.workspace.createProposal({ content: full });
        expect((await store.workspace.getProposal(p.id))!.draft).toEqual(full);
        const settings = { ...DEMO_SETTINGS, businessName: "Señor Studio", logoDataUrl: null };
        await desk.updateSettings(settings);
        expect(await desk.settings()).toEqual(settings);
      });

      it("knows whether the draft still differs from what is live", async () => {
        const p = await published();
        const dirty = async () => (await store.workspace.getProposal(p.id))!.draftDirty;
        expect(await dirty()).toBe(false);
        await desk.saveDraft(p.id, sample({ title: "Changed" }), p.revision);
        expect(await dirty()).toBe(true);
        await desk.saveDraft(p.id, sample(), p.revision + 1);
        expect(await dirty()).toBe(false);
      });

      it("lets the studio keep working on an archived proposal", async () => {
        const p = await published();
        await desk.setArchived(p.id, true);
        expect(await desk.saveDraft(p.id, sample({ title: "Still editing" }), p.revision)).toMatchObject({ ok: true, revision: p.revision + 1, savedAt: expect.stringMatching(ISO) });
        expect(await desk.publish(p.id, p.revision + 1)).toMatchObject({ ok: true, version: { number: 2 } });
      });

      it("only moves a proposal up the list when its content or status changes", async () => {
        const first = await published();
        const second = await published();
        const order = async () => (await desk.dashboard()).rows.map((r) => r.id);
        expect(await order()).toEqual([second.id, first.id]);
        await client.recordView(first.token, first.versionId);
        await desk.setArchived(first.id, true);
        await desk.setArchived(first.id, false);
        await desk.replaceShareToken(first.id);
        expect(await order()).toEqual([second.id, first.id]);
        tick();
        await desk.saveDraft(first.id, sample({ title: "Changed" }), first.revision);
        expect(await order()).toEqual([first.id, second.id]);
      });

      it("removes everything about a deleted proposal", async () => {
        const p = await published();
        await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message: "" });
        expect(await desk.delete(p.id)).toBe("deleted");
        expect(await desk.detail(p.id)).toBeNull();
        expect(await store.workspace.getVersion(p.versionId)).toBeNull();
        expect(await client.open(p.token)).toBeNull();
        expect((await desk.dashboard()).activity).toEqual([]);
      });
    });

    describe("history", () => {
      it("reads the same whatever the store", async () => {
        const p = await published();
        await client.recordView(p.token, p.versionId);
        for (const message of ["One", "Two", "Three"]) await client.sendConfiguration({ ...p, ids: ["a"], clientName: "Ana", message });
        await client.accept({ ...p, ids: ["a"], clientName: "Ana" });
        await desk.openRevision(p.id, {});
        const reopened = (await desk.detail(p.id))!;
        await desk.saveDraft(p.id, sample({ title: "Renamed" }), reopened.proposal.revision);
        await desk.publish(p.id, reopened.proposal.revision + 1);
        await client.decline({ ...p, versionId: (await client.open(p.token))!.versionId, clientName: "Ben", reason: "Not now" });
        await desk.setArchived(p.id, true);
        await desk.setArchived(p.id, true);
        await desk.setArchived(p.id, false);
        await desk.replaceShareToken(p.id);

        const { activity, configurations, versions, proposal } = (await desk.detail(p.id))!;
        expect(activity.map((a) => [a.type, a.detail])).toEqual([
          ["link_replaced", ""],
          ["restored", ""],
          ["archived", ""],
          ["declined", "Ben: Not now"],
          ["published", "Version 2"],
          ["revision_opened", ""],
          ["accepted", "Ana accepted version 1"],
          ["configuration_sent", "Ana sent a configuration"],
          ["configuration_sent", "Ana sent a configuration"],
          ["configuration_sent", "Ana sent a configuration"],
          ["viewed", "Version 1"],
          ["published", "Version 1"],
          ["created", ""],
        ]);
        expect(new Set(activity.map((a) => a.proposalTitle))).toEqual(new Set(["Renamed"]));
        expect(configurations.map((c) => [c.message, c.versionNumber])).toEqual([["Three", 1], ["Two", 1], ["One", 1]]);
        expect(versions.map((v) => v.number)).toEqual([2, 1]);
        expect(proposal).toMatchObject({ status: "declined", revision: 6, revisionOpen: false, draftDirty: false, archivedAt: null });
      });

      it("names the original on a copy, and the decline's proposal", async () => {
        const p = await published();
        const copy = (await desk.detail((await desk.duplicate(p.id))!))!;
        expect(copy.activity.map((a) => [a.type, a.detail])).toEqual([["duplicated", "Copied from Test project"]]);
        expect(copy.proposal).toMatchObject({ status: "draft", revision: 1, currentVersionId: null, draft: { title: "Test project (copy)" } });
        const declined = await store.client.decline({ token: p.token, versionId: p.versionId, today: "2027-01-10", clientName: "Ana", reason: "" });
        expect(declined).toMatchObject({ ok: true, id: p.id, at: expect.stringMatching(ISO) });
        expect((await desk.detail(p.id))!.activity[0]!.detail).toBe("Ana declined");
      });

      it("still counts a first view after the proposal expired", async () => {
        const p = await published({ expiresOn: "2027-01-11" });
        now = new Date("2027-01-20T04:00:00Z");
        await client.recordView(p.token, p.versionId);
        expect((await desk.detail(p.id))!).toMatchObject({ status: "expired", proposal: { status: "viewed" } });
      });
    });
  });
}
