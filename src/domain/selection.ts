import { closure, dependents, indexById } from "./graph";
import type { ChoiceGroup, Deliverable, Scope } from "./schema";

/** `auto` lists items present only because something else needed them. */
export interface Selection {
  ids: string[];
  auto: string[];
}

export type ChangeReason =
  | "requested"
  | "dependency" // added because causeId needs it
  | "conflict" // removed because causeId is the alternative now chosen
  | "dependent" // removed because it needs causeId, which is gone
  | "unneeded" // removed because nothing needs it any more
  | "group"; // added because its group needs one choice

export interface Change {
  id: string;
  action: "added" | "removed";
  reason: ChangeReason;
  causeId: string | null;
}

export type Blocked =
  | { code: "required" }
  | { code: "needed_by_required"; otherId: string }
  | { code: "only_choice"; groupId: string }
  | { code: "conflicts_with_required"; otherId: string }
  | { code: "impossible" };

export type ToggleResult =
  | { ok: true; selection: Selection; changes: Change[] }
  | { ok: false; blocked: Blocked };

interface Model {
  byId: Map<string, Deliverable>;
  groups: Map<string, ChoiceGroup>;
  members: Map<string, Deliverable[]>;
}

const models = new WeakMap<Scope, Model>();

export function modelOf(scope: Scope): Model {
  let model = models.get(scope);
  if (!model) {
    const groups = indexById(scope.choiceGroups);
    const members = new Map<string, Deliverable[]>(scope.choiceGroups.map((g) => [g.id, []]));
    for (const item of scope.deliverables) if (item.choiceGroupId) members.get(item.choiceGroupId)?.push(item);
    model = { byId: indexById(scope.deliverables), groups, members };
    models.set(scope, model);
  }
  return model;
}

/** Document order, unknown ids dropped. Gives every selection one canonical form. */
export function canonical(scope: Scope, ids: Iterable<string>): string[] {
  const set = new Set(ids);
  return scope.deliverables.filter((d) => set.has(d.id)).map((d) => d.id);
}

/** Required items and everything they need. The client can never remove these. */
export function lockedIds(scope: Scope): Set<string> {
  const { byId } = modelOf(scope);
  return closure(byId, scope.deliverables.filter((d) => d.required).map((d) => d.id));
}

/** The first pair of ids that belong to the same choice group. */
export function findConflict(scope: Scope, ids: Iterable<string>): [string, string] | null {
  const { byId, groups } = modelOf(scope);
  const taken = new Map<string, string>();
  for (const id of ids) {
    const groupId = byId.get(id)?.choiceGroupId;
    if (!groupId || !groups.has(groupId)) continue;
    const other = taken.get(groupId);
    if (other && other !== id) return [other, id];
    taken.set(groupId, id);
  }
  return null;
}

/**
 * The cheapest valid selection containing `base` and nothing in `excluded`, or null.
 * Searches the options of each unfilled "exactly one" group, cutting branches that
 * already cost more than the best found.
 */
export function cheapestCompletion(
  scope: Scope,
  base: Iterable<string>,
  excluded: ReadonlySet<string> = new Set(),
): Set<string> | null {
  const { byId, members } = modelOf(scope);
  const mustFill = scope.choiceGroups.filter((g) => g.mode === "exactly_one");
  const start = closure(byId, base);
  let best: { ids: Set<string>; cost: number } | null = null;
  let nodes = 0;

  const costOf = (ids: Set<string>) => {
    let cost = 0;
    for (const id of ids) cost += byId.get(id)!.priceMinor;
    return cost;
  };

  const visit = (ids: Set<string>) => {
    if (best && nodes++ > 100_000) return;
    for (const id of ids) if (excluded.has(id)) return;
    if (findConflict(scope, ids)) return;
    const cost = costOf(ids);
    if (best && cost >= best.cost) return;
    const open = mustFill.find((g) => !members.get(g.id)!.some((m) => ids.has(m.id)));
    if (!open) {
      best = { ids, cost };
      return;
    }
    const options = [...members.get(open.id)!].sort((a, b) => a.priceMinor - b.priceMinor);
    for (const option of options) visit(new Set([...ids, ...closure(byId, [option.id])]));
  };

  visit(start);
  return (best as { ids: Set<string>; cost: number } | null)?.ids ?? null;
}

/** Required items, plus the studio's suggestions that fit together, plus any forced choice. */
export function suggestedSelection(scope: Scope): Selection {
  const { byId } = modelOf(scope);
  let ids = lockedIds(scope);
  const wanted = new Set(ids);
  for (const item of scope.deliverables) {
    if (!item.suggested || ids.has(item.id)) continue;
    const next = new Set([...ids, ...closure(byId, [item.id])]);
    if (cheapestCompletion(scope, next)) {
      ids = next;
      wanted.add(item.id);
    }
  }
  const complete = cheapestCompletion(scope, ids) ?? ids;
  return {
    ids: canonical(scope, complete),
    auto: canonical(scope, [...ids].filter((id) => !wanted.has(id))),
  };
}

export type SelectionIssue =
  | { code: "unknown"; id: string }
  | { code: "duplicate"; id: string }
  | { code: "missing_required"; id: string }
  | { code: "missing_dependency"; id: string; neededBy: string }
  | { code: "conflict"; id: string; otherId: string }
  | { code: "unfilled_group"; groupId: string };

/** Strict check used by the server on whatever the browser sends. Empty means valid. */
export function validateSelection(scope: Scope, ids: readonly string[]): SelectionIssue[] {
  const { byId, members } = modelOf(scope);
  const set = new Set(ids);
  const issues: SelectionIssue[] = [];
  if (set.size !== ids.length) issues.push({ code: "duplicate", id: ids.find((id, i) => ids.indexOf(id) !== i)! });
  for (const id of set) if (!byId.has(id)) issues.push({ code: "unknown", id });
  for (const item of scope.deliverables) {
    if (item.required && !set.has(item.id)) issues.push({ code: "missing_required", id: item.id });
    if (!set.has(item.id)) continue;
    for (const dep of item.dependsOn) {
      if (byId.has(dep) && !set.has(dep)) issues.push({ code: "missing_dependency", id: dep, neededBy: item.id });
    }
  }
  const conflict = findConflict(scope, canonical(scope, set));
  if (conflict) issues.push({ code: "conflict", id: conflict[1], otherId: conflict[0] });
  for (const group of scope.choiceGroups) {
    if (group.mode === "exactly_one" && !members.get(group.id)!.some((m) => set.has(m.id))) {
      issues.push({ code: "unfilled_group", groupId: group.id });
    }
  }
  return issues;
}

/** Selects or deselects one item and settles every consequence. The result is always valid. */
export function toggle(scope: Scope, current: Selection, id: string): ToggleResult {
  const { byId } = modelOf(scope);
  if (!byId.has(id)) return { ok: false, blocked: { code: "impossible" } };
  return current.ids.includes(id) ? deselect(scope, current, id) : select(scope, current, id);
}

function select(scope: Scope, current: Selection, id: string): ToggleResult {
  const { byId, groups } = modelOf(scope);
  const locked = lockedIds(scope);
  const incoming = closure(byId, [id]);
  if (findConflict(scope, incoming)) return { ok: false, blocked: { code: "impossible" } };

  const ids = new Set(current.ids);
  const changes: Change[] = [];

  for (const addId of canonical(scope, incoming)) {
    const groupId = byId.get(addId)!.choiceGroupId;
    if (!groupId || !groups.has(groupId)) continue;
    const rival = [...ids].find((x) => x !== addId && byId.get(x)!.choiceGroupId === groupId);
    if (!rival) continue;
    if (locked.has(rival)) return { ok: false, blocked: { code: "conflicts_with_required", otherId: rival } };
    const fallout = dependents(byId, rival, ids);
    ids.delete(rival);
    changes.push({ id: rival, action: "removed", reason: "conflict", causeId: addId });
    for (const gone of canonical(scope, fallout)) {
      ids.delete(gone);
      changes.push({ id: gone, action: "removed", reason: "dependent", causeId: rival });
    }
  }

  const auto = new Set(current.auto);
  auto.delete(id);
  for (const addId of canonical(scope, incoming)) {
    if (ids.has(addId)) continue;
    ids.add(addId);
    if (addId === id) {
      changes.unshift({ id, action: "added", reason: "requested", causeId: null });
    } else {
      auto.add(addId);
      changes.push({ id: addId, action: "added", reason: "dependency", causeId: id });
    }
  }
  return settle(scope, ids, auto, changes, new Set());
}

function deselect(scope: Scope, current: Selection, id: string): ToggleResult {
  const { byId, groups, members } = modelOf(scope);
  const item = byId.get(id)!;
  if (item.required) return { ok: false, blocked: { code: "required" } };
  if (lockedIds(scope).has(id)) {
    const holder = scope.deliverables.find((d) => d.required && closure(byId, [d.id]).has(id))!;
    return { ok: false, blocked: { code: "needed_by_required", otherId: holder.id } };
  }
  const group = item.choiceGroupId ? groups.get(item.choiceGroupId) : undefined;
  if (group?.mode === "exactly_one" && members.get(group.id)!.some((m) => m.id !== id)) {
    // Emptying a "choose one" group is not a choice. The client picks another option instead.
    return { ok: false, blocked: { code: "only_choice", groupId: group.id } };
  }

  const ids = new Set(current.ids);
  const changes: Change[] = [{ id, action: "removed", reason: "requested", causeId: null }];
  const fallout = dependents(byId, id, ids);
  ids.delete(id);
  for (const gone of canonical(scope, fallout)) {
    ids.delete(gone);
    changes.push({ id: gone, action: "removed", reason: "dependent", causeId: id });
  }
  return settle(scope, ids, new Set(current.auto), changes, new Set([id]));
}

/** Drops leftovers nobody needs, then refills any "exactly one" group left empty. */
function settle(
  scope: Scope,
  ids: Set<string>,
  auto: Set<string>,
  changes: Change[],
  excluded: ReadonlySet<string>,
): ToggleResult {
  const { byId, groups } = modelOf(scope);
  const locked = lockedIds(scope);

  let settled = false;
  while (!settled) {
    settled = true;
    for (const candidate of canonical(scope, auto)) {
      if (!ids.has(candidate)) {
        auto.delete(candidate);
        continue;
      }
      const groupId = byId.get(candidate)!.choiceGroupId;
      const holdsGroup = groupId ? groups.get(groupId)?.mode === "exactly_one" : false;
      const needed = [...ids].some((other) => byId.get(other)!.dependsOn.includes(candidate));
      if (needed || holdsGroup || locked.has(candidate)) continue;
      ids.delete(candidate);
      auto.delete(candidate);
      changes.push({ id: candidate, action: "removed", reason: "unneeded", causeId: null });
      settled = false;
    }
  }

  const complete = cheapestCompletion(scope, ids, excluded);
  if (!complete) return { ok: false, blocked: { code: "impossible" } };
  for (const added of canonical(scope, complete)) {
    if (!ids.has(added)) changes.push({ id: added, action: "added", reason: "group", causeId: null });
  }
  return {
    ok: true,
    selection: { ids: canonical(scope, complete), auto: canonical(scope, auto) },
    changes,
  };
}
