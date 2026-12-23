import { closure, findCycle } from "./graph";
import type { ProposalContent } from "./schema";
import { completeSelection, findConflict, lockedIds, modelOf } from "./selection";

export type BuilderSection = "basics" | "scope" | "pricing" | "payments" | "terms";

export interface PublishIssue {
  severity: "error" | "warning";
  section: BuilderSection;
  /** Deliverable, group, milestone or category the message is about. */
  targetId: string | null;
  message: string;
}

/** Everything that must hold before a client can see a proposal. Errors block publishing. */
export function checkPublishable(content: ProposalContent, today: string): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const error = (section: BuilderSection, message: string, targetId: string | null = null) =>
    issues.push({ severity: "error", section, targetId, message });
  const warn = (section: BuilderSection, message: string, targetId: string | null = null) =>
    issues.push({ severity: "warning", section, targetId, message });

  if (!content.title.trim()) error("basics", "Add a project title.");
  if (!content.client.name.trim() && !content.client.company.trim()) error("basics", "Add the client's name or company.");
  if (!content.intro.trim()) warn("basics", "The cover introduction is empty.");
  if (content.expiresOn && content.expiresOn < today) error("basics", "The expiry date has passed. Choose a later date.");
  if (content.expiresOn && content.startOn && content.startOn < content.expiresOn) {
    warn("basics", "The project starts before the proposal expires. A late acceptance will move the schedule.");
  }

  checkScope(content, error, warn);

  if (content.milestones.length === 0) {
    error("payments", "Add at least one payment milestone.");
  } else {
    const total = content.milestones.reduce((sum, m) => sum + m.shareBp, 0);
    if (total !== 10_000) error("payments", `Payment shares add up to ${total / 100}%. They must total 100%.`);
    for (const m of content.milestones) if (!m.title.trim()) error("payments", "Name every payment milestone.", m.id);
  }
  for (const d of content.discounts) if (!d.label.trim()) error("pricing", "Name every discount.", d.id);
  if (!content.paymentTerms.trim()) warn("terms", "Payment terms are empty.");
  return issues;
}

type Report = (section: BuilderSection, message: string, targetId?: string | null) => void;

function checkScope(content: ProposalContent, error: Report, warn: Report) {
  const { byId, members } = modelOf(content);
  const name = (id: string) => byId.get(id)?.title.trim() || "Untitled item";
  const categories = new Set(content.categories.map((c) => c.id));
  const groups = new Set(content.choiceGroups.map((g) => g.id));

  if (content.deliverables.length === 0) return error("scope", "Add at least one deliverable.");
  if (byId.size !== content.deliverables.length) return error("scope", "Two deliverables share an id. Remove one and add it again.");

  for (const item of content.deliverables) {
    if (!item.title.trim()) error("scope", "Name every deliverable.", item.id);
    if (!categories.has(item.categoryId)) error("scope", `${name(item.id)} has no category.`, item.id);
    if (item.choiceGroupId && !groups.has(item.choiceGroupId)) error("scope", `${name(item.id)} points to a missing choice group.`, item.id);
    if (item.required && item.choiceGroupId) error("scope", `${name(item.id)} is always included, so it can't be one of several choices.`, item.id);
    if (item.dependsOn.some((d) => !byId.has(d))) error("scope", `${name(item.id)} depends on an item that no longer exists.`, item.id);
    if (item.effortHours === 0) warn("scope", `${name(item.id)} has no effort estimate, so it adds no time.`, item.id);
  }
  for (const c of content.categories) if (!c.name.trim()) error("scope", "Name every category.", c.id);
  for (const g of content.choiceGroups) {
    if (!g.name.trim()) error("scope", "Name every choice group.", g.id);
    if (members.get(g.id)!.length < 2) error("scope", `${g.name.trim() || "A choice group"} needs at least two options.`, g.id);
  }

  const cycle = findCycle(content.deliverables);
  if (cycle) return error("scope", `These items depend on each other in a loop: ${[...cycle, cycle[0]!].map(name).join(" → ")}.`, cycle[0]);

  const locked = lockedIds(content);
  const clash = findConflict(content, locked);
  if (clash) return error("scope", `Items that are always included need both ${name(clash[0])} and ${name(clash[1])}, but only one can be chosen.`, clash[0]);
  const tooComplex = "The choice groups and dependencies have too many combinations to check. Remove some links between them.";
  const smallest = completeSelection(content, locked).status;
  if (smallest === "none") return error("scope", "No valid combination exists. Review the choice groups and dependencies.");
  if (smallest === "unknown") return error("scope", tooComplex);

  for (const item of content.deliverables) {
    if (item.required) continue;
    const { status } = completeSelection(content, new Set([...locked, ...closure(byId, [item.id])]));
    if (status === "unknown") return error("scope", tooComplex, item.id);
    if (status === "none") {
      error("scope", `${name(item.id)} can never be selected, because what it needs conflicts with the rest of the project.`, item.id);
    }
  }
}
