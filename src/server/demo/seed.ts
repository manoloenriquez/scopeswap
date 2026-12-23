import type { ProposalContent } from "@/domain/schema";
import { suggestedSelection, toggle } from "@/domain/selection";
import { addDays, todayIn } from "@/domain/timeline";
import { ClientService, WorkspaceService } from "../services";
import type { SqliteRepository } from "../sqlite/repository";
import * as demo from "./content";

export const DEMO_SETTINGS = demo.DEMO_SETTINGS;

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Replaces the sample proposals with fresh ones dated around today. History is created by
 * running the real services with the clock turned back, so sample data obeys every rule.
 */
export async function resetDemo(repo: SqliteRepository): Promise<void> {
  const base = Date.now();
  repo.removeDemoProposals();

  const run = async (
    make: (dates: { expiresOn: string | null; startOn: string | null }) => ProposalContent,
    dates: { expires: number; starts: number },
    story: (s: Story) => Promise<void>,
  ) => {
    const today = todayIn(DEMO_SETTINGS.timezone, new Date(base));
    const content = make({ expiresOn: addDays(today, dates.expires), startOn: addDays(today, dates.starts) });
    await story(new Story(repo, base, content));
  };

  await run(demo.mobileApp, { expires: 45, starts: 60 }, async (s) => {
    await s.at(-1.1).create();
  });

  await run(demo.dentalBooking, { expires: -4, starts: 2 }, async (s) => {
    await s.at(-34).create();
    await s.at(-33.6).publish();
    await s.at(-32.8).view();
  });

  await run(demo.creativePortfolio, { expires: 6, starts: 12 }, async (s) => {
    await s.at(-24).create();
    await s.at(-23.5).publish();
    await s.at(-22.7).view();
    await s.at(-17.3).decline("Bea Lontoc", "We have to move the launch to next year. The proposal itself was very clear.");
  });

  await run(demo.coffeeLaunch, { expires: 3, starts: 1 }, async (s) => {
    await s.at(-19).create();
    await s.at(-18.6).publish();
    await s.at(-18.2).view();
    await s.at(-16.9).accept("Rafael Ocampo", []);
  });

  await run(demo.textileStore, { expires: 16, starts: 10 }, async (s) => {
    await s.at(-13).create();
    await s.at(-12.4).publish();
    await s.at(-11.8).view();
    await s.at(-10.1).send("Tala Magsino", ["habi-wholesale"], "Could we include wholesale if payments stay local for now?", ["habi-pay-local"]);
    await s.at(-8.7).revise((c) => ({
      ...c,
      discounts: c.discounts.map((d) => (d.type === "fixed" ? { ...d, amountMinor: 20_000_00 } : d)),
      deliverables: c.deliverables.map((d) => (d.id === "habi-wholesale" ? { ...d, suggested: true, priceMinor: 40_000_00 } : d)),
    }));
    await s.at(-8.2).view();
    await s.at(-6.4).accept("Tala Magsino", []);
  });

  await run(demo.reservations, { expires: 21, starts: 18 }, async (s) => {
    await s.at(-2.4).create();
    await s.at(-0.9).publish();
  });

  await run(demo.applianceRedesign, { expires: 24, starts: 14 }, async (s) => {
    await s.at(-5).create();
    await s.at(-3.6).publish();
    await s.at(-3.1).view();
    await s
      .at(-0.21)
      .send("Paolo Santillan", ["isla-booking"], "Our service team would like booking from day one. What could we move to a later phase to stay under ₱700,000?", ["isla-bulk"]);
  });
}

class Story {
  private time: number;
  private readonly workspace: WorkspaceService;
  private readonly client: ClientService;
  private readonly repo: SqliteRepository;
  private id = "";

  constructor(repo: SqliteRepository, private readonly base: number, private content: ProposalContent) {
    this.time = base;
    const clock = () => new Date(this.time);
    this.repo = repo.withClock(clock);
    this.workspace = new WorkspaceService(this.repo, clock);
    this.client = new ClientService(this.repo, clock);
  }

  at(days: number) {
    this.time = Math.min(this.base - MINUTE, this.base + days * DAY);
    return this;
  }
  async create() {
    this.id = (await this.repo.createProposal({ content: this.content, isDemo: true })).id;
  }
  async publish() {
    const { proposal } = (await this.workspace.detail(this.id))!;
    const result = await this.workspace.publish(this.id, proposal.revision);
    if (!result.ok) throw new Error(`Sample proposal "${this.content.title}" could not be published: ${JSON.stringify(result)}`);
  }
  async revise(change: (c: ProposalContent) => ProposalContent) {
    this.content = change(this.content);
    const { proposal } = (await this.workspace.detail(this.id))!;
    await this.workspace.saveDraft(this.id, this.content, proposal.revision);
    await this.publish();
  }
  async view() {
    const { token, versionId } = await this.link();
    await this.client.recordView(token, versionId);
  }
  async accept(clientName: string, toggles: string[]) {
    must(await this.client.accept({ ...(await this.link()), quotedOn: this.today(), ids: this.pick(toggles), clientName }));
  }
  async decline(clientName: string, reason: string) {
    must(await this.client.decline({ ...(await this.link()), clientName, reason }));
  }
  async send(clientName: string, add: string[], message: string, also: string[] = []) {
    must(await this.client.sendConfiguration({ ...(await this.link()), quotedOn: this.today(), ids: this.pick([...add, ...also]), clientName, message }));
  }

  private today() {
    return todayIn(DEMO_SETTINGS.timezone, new Date(this.time));
  }
  private async link() {
    const p = (await this.repo.getProposal(this.id))!;
    return { token: p.shareToken, versionId: p.currentVersionId! };
  }
  private pick(toggles: string[]) {
    let selection = suggestedSelection(this.content);
    for (const id of toggles) {
      const result = toggle(this.content, selection, id);
      if (result.ok) selection = result.selection;
    }
    return selection.ids;
  }
}

function must(result: { ok: boolean }) {
  if (!result.ok) throw new Error(`Sample data step failed: ${JSON.stringify(result)}`);
}

/**
 * The link behind /demo, or null if there is none to show. /demo is public, but samples can
 * be edited like any proposal. So visitors only get a sample still showing its original
 * version on its original link. The owner gets it in any state.
 */
export async function demoToken(repo: SqliteRepository, isOwner: boolean): Promise<string | null> {
  for (const p of await repo.listProposals()) {
    if (!p.isDemo || p.archivedAt || !p.currentVersionId) continue;
    // The first version never changes, so it identifies the sample whatever was done to it since.
    const first = (await repo.listVersions(p.id)).at(-1);
    if (!first?.content.deliverables.some((d) => d.id === demo.FLAGSHIP_ITEM)) continue;
    if (isOwner || (first.id === p.currentVersionId && !repo.linkWasReplaced(p.id))) return p.shareToken;
  }
  return null;
}
