import type { PlanReason } from "./optimizer";
import { RESERVE_PERCENT } from "./optimizer";
import { formatMoney } from "./money";
import type { Currency, Impact, Scope } from "./schema";
import { modelOf, type Blocked, type Change } from "./selection";

export const IMPACT_LABEL: Record<Impact, string> = {
  high: "High impact",
  medium: "Worth having",
  low: "Nice to have",
};

const namer = (scope: Scope) => (id: string) => modelOf(scope).byId.get(id)?.title || "Untitled item";
const groupNamer = (scope: Scope) => (id: string) => modelOf(scope).groups.get(id)?.name || "this group";

const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** One or two sentences covering everything a toggle changed. */
export function describeChanges(scope: Scope, changes: readonly Change[]): string {
  const name = namer(scope);
  const main = changes.find((c) => c.reason === "requested");
  const pick = (reason: Change["reason"]) => changes.filter((c) => c.reason === reason).map((c) => name(c.id));
  const parts: string[] = [];
  if (main) parts.push(`${name(main.id)} ${main.action}.`);

  const needed = pick("dependency");
  if (needed.length) parts.push(`Also added ${list(needed)}, which it needs.`);
  const swapped = pick("conflict");
  if (swapped.length) parts.push(`Replaced ${list(swapped)}, because only one of these options can be chosen.`);
  const lost = pick("dependent");
  if (lost.length) {
    const cause = changes.find((c) => c.reason === "dependent")!.causeId!;
    parts.push(`Also removed ${list(lost)}, which ${lost.length > 1 ? "need" : "needs"} ${name(cause)}.`);
  }
  const unneeded = pick("unneeded");
  if (unneeded.length) parts.push(`Also removed ${list(unneeded)}, which nothing else needs now.`);
  const filled = pick("group");
  if (filled.length) parts.push(`Added ${list(filled)}, because one option must be chosen.`);
  return parts.join(" ");
}

export function describeBlocked(scope: Scope, blocked: Blocked): string {
  const name = namer(scope);
  switch (blocked.code) {
    case "required":
      return "This is part of every version of the project.";
    case "needed_by_required":
      return `${name(blocked.otherId)} is always included and needs this.`;
    case "only_choice":
      return `One option in ${groupNamer(scope)(blocked.groupId)} is needed. Pick another to replace this one.`;
    case "conflicts_with_required":
      return `This can't be combined with ${name(blocked.otherId)}, which is always included.`;
    case "impossible":
      return "This can't be combined with the rest of the project.";
  }
}

export function describeReason(scope: Scope, reason: PlanReason, currency: Currency): string {
  const name = namer(scope);
  switch (reason.code) {
    case "required":
      return "Always included";
    case "needed_by":
      return `Needed by ${name(reason.otherId)}`;
    case "choice":
      return `Chosen for ${groupNamer(scope)(reason.groupId)}`;
    case "impact":
      return `${IMPACT_LABEL[reason.impact]}, and it fits`;
    case "essential_only":
      return "Optional, so left out of the essentials";
    case "low_impact":
      return "Nice to have, so left out to protect the budget";
    case "conflict":
      return `Can't be combined with ${name(reason.otherId)}`;
    case "over_budget":
      return `Would go ${formatMoney(reason.overMinor, currency)} over budget`;
    case "over_reserve":
      return `Would use ${formatMoney(reason.overMinor, currency)} of the ${RESERVE_PERCENT}% kept in reserve`;
    case "outranked":
      return "Other items deliver more for the same money";
  }
}
