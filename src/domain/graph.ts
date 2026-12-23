import type { Deliverable } from "./schema";

export type Node = Pick<Deliverable, "id" | "dependsOn">;

export function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/** Every id reachable through dependencies, including the starting ids. Safe on cyclic input. */
export function closure(nodes: ReadonlyMap<string, Node>, ids: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = nodes.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    stack.push(...node.dependsOn);
  }
  return seen;
}

/** Every id in `within` that directly or indirectly depends on `id`, excluding `id`. */
export function dependents(nodes: ReadonlyMap<string, Node>, id: string, within: Iterable<string>): Set<string> {
  const found = new Set<string>();
  for (const other of within) {
    if (other !== id && closure(nodes, [other]).has(id)) found.add(other);
  }
  return found;
}

/** Returns one cycle as an ordered path of ids (A needs B needs A gives [A, B]), or null. */
export function findCycle(nodes: readonly Node[]): string[] | null {
  const byId = indexById(nodes);
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];

  const visit = (id: string): string[] | null => {
    if (state.get(id) === "done") return null;
    if (state.get(id) === "open") return path.slice(path.indexOf(id));
    state.set(id, "open");
    path.push(id);
    for (const next of byId.get(id)?.dependsOn ?? []) {
      if (!byId.has(next)) continue;
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    state.set(id, "done");
    return null;
  };

  for (const node of nodes) {
    const cycle = visit(node.id);
    if (cycle) return cycle;
  }
  return null;
}

/** Whether adding "`from` needs `to`" would close a loop. */
export function wouldCreateCycle(nodes: readonly Node[], from: string, to: string): boolean {
  return from === to || closure(indexById(nodes), [to]).has(from);
}
