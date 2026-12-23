"use client";
import { closestCorners, DndContext, KeyboardSensor, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, ChevronUp, Copy, Ellipsis, GripVertical, PencilLine, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { IMPACT_LABEL } from "@/domain/explain";
import { wouldCreateCycle } from "@/domain/graph";
import { IMPACTS, MAX_DELIVERABLES, type Category, type ChoiceGroup, type Deliverable, type Impact, type ProposalContent } from "@/domain/schema";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/dates";
import { Button, IconButton } from "../ui/button";
import { Field } from "../ui/field";
import { Menu, MenuDivider, MenuItem } from "../ui/menu";
import { currencySymbol } from "@/domain/money";
import { MoneyInput, NumberInput } from "../ui/money-input";
import { useToast } from "../ui/toast";
import { EditorSection, IssueNotes, newId, nudge, patch, type EditorProps } from "./shared";

type Inclusion = "required" | "suggested" | "optional";
const inclusionOf = (d: Deliverable): Inclusion => (d.required ? "required" : d.suggested ? "suggested" : "optional");
const COLUMNS = "sm:grid-cols-[1.75rem_minmax(0,1fr)_7.5rem_5.25rem_8.25rem_4rem]";

export function ScopeEditor(props: EditorProps) {
  const { content, update } = props;
  const [expanded, setExpanded] = useState<string | null>(null);
  const toast = useToast();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const name = (id: string | number) => content.deliverables.find((d) => d.id === id)?.title || content.categories.find((c) => `cat:${c.id}` === id)?.name || "item";

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) update((c) => ({ ...c, deliverables: moveTo(c, String(active.id), String(over.id)) }));
  };

  const addItem = (categoryId: string) => {
    if (content.deliverables.length >= MAX_DELIVERABLES) return toast(`A proposal can hold ${MAX_DELIVERABLES} deliverables.`);
    const id = newId();
    const item: Deliverable = { id, categoryId, title: "", summary: "", details: "", priceMinor: 0, effortHours: 0, required: false, suggested: false, impact: "medium", dependsOn: [], choiceGroupId: null };
    update((c) => ({ ...c, deliverables: [...c.deliverables, item] }));
    requestAnimationFrame(() => document.getElementById(`title-${id}`)?.focus());
  };

  const removeItem = (item: Deliverable) => {
    const index = content.deliverables.indexOf(item);
    const reliant = content.deliverables.filter((d) => d.dependsOn.includes(item.id)).map((d) => d.id);
    update((c) => ({ ...c, deliverables: c.deliverables.filter((d) => d.id !== item.id).map((d) => ({ ...d, dependsOn: d.dependsOn.filter((x) => x !== item.id) })) }));
    toast(`${item.title || "Deliverable"} removed${reliant.length ? `, along with ${plural(reliant.length, "link")} to it` : ""}.`, {
      action: {
        label: "Undo",
        run: () =>
          update((c) => {
            const restored = c.deliverables.map((d) => (reliant.includes(d.id) ? { ...d, dependsOn: [...d.dependsOn, item.id] } : d));
            restored.splice(index, 0, item);
            return { ...c, deliverables: restored };
          }),
      },
    });
  };

  const duplicateItem = (item: Deliverable) => {
    if (content.deliverables.length >= MAX_DELIVERABLES) return toast(`A proposal can hold ${MAX_DELIVERABLES} deliverables.`);
    const copy = { ...item, id: newId(), title: `${item.title} (copy)`.slice(0, 160) };
    update((c) => {
      const next = [...c.deliverables];
      next.splice(next.findIndex((d) => d.id === item.id) + 1, 0, copy);
      return { ...c, deliverables: next };
    });
    setExpanded(copy.id);
  };

  return (
    <>
      <EditorSection title="Deliverables" about="Drag to reorder or move between categories. Suggested items start selected on your client's page.">
        <DndContext
          id="scope"
          sensors={sensors}
          collisionDetection={closestCorners}
          modifiers={[({ transform }) => ({ ...transform, x: 0 })]}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements: {
              onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
              // A drag starts over itself. Announcing that would cut off "Picked up".
              onDragOver: ({ active, over }) => (over && over.id !== active.id ? `${name(active.id)} is over ${name(over.id)}.` : undefined),
              onDragEnd: ({ active, over }) => (over ? `${name(active.id)} dropped at ${name(over.id)}.` : `${name(active.id)} returned to its place.`),
              onDragCancel: ({ active }) => `Moving ${name(active.id)} was cancelled.`,
            },
          }}
        >
          <div className="space-y-8">
            {content.categories.map((category, i) => (
              <CategoryBlock
                key={category.id}
                {...props}
                category={category}
                index={i}
                expanded={expanded}
                setExpanded={setExpanded}
                onAdd={() => addItem(category.id)}
                onRemove={removeItem}
                onDuplicate={duplicateItem}
              />
            ))}
          </div>
        </DndContext>
        <Button className="mt-6" onClick={() => update((c) => ({ ...c, categories: [...c.categories, { id: newId(), name: "", description: "" }] }))} disabled={content.categories.length >= 30}>
          <Plus /> Add category
        </Button>
      </EditorSection>
      <ChoiceGroups {...props} />
    </>
  );
}

function moveTo(c: ProposalContent, activeId: string, overId: string): Deliverable[] {
  const active = c.deliverables.find((d) => d.id === activeId);
  if (!active) return c.deliverables;
  const rest = c.deliverables.filter((d) => d.id !== activeId);
  if (overId.startsWith("cat:")) return [...rest, { ...active, categoryId: overId.slice(4) }];
  const over = c.deliverables.find((d) => d.id === overId);
  if (!over) return c.deliverables;
  const movingDown = active.categoryId === over.categoryId && c.deliverables.indexOf(active) < c.deliverables.indexOf(over);
  rest.splice(rest.indexOf(over) + (movingDown ? 1 : 0), 0, { ...active, categoryId: over.categoryId });
  return rest;
}

/** Moves an item past its neighbor in the same category, wherever they sit in the full list. */
function nudgeItem(c: ProposalContent, id: string, by: -1 | 1): Deliverable[] {
  const item = c.deliverables.find((d) => d.id === id)!;
  const peers = c.deliverables.filter((d) => d.categoryId === item.categoryId);
  const neighbor = peers[peers.indexOf(item) + by];
  return neighbor ? moveTo(c, id, neighbor.id) : c.deliverables;
}

type RowActions = { onRemove: (d: Deliverable) => void; onDuplicate: (d: Deliverable) => void; expanded: string | null; setExpanded: (id: string | null) => void };

function CategoryBlock({ category, index, onAdd, ...rest }: EditorProps & RowActions & { category: Category; index: number; onAdd: () => void }) {
  const { content, update, issues } = rest;
  const items = content.deliverables.filter((d) => d.categoryId === category.id);
  const { setNodeRef, isOver } = useDroppable({ id: `cat:${category.id}` });
  const label = category.name || "Untitled category";
  const set = (change: Partial<Category>) => update((c) => ({ ...c, categories: patch(c.categories, category.id, change) }));
  return (
    <div ref={setNodeRef} className={cn("rounded-lg transition-shadow", isOver && "shadow-[0_0_0_2px_var(--accent)]")}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <input aria-label="Category name" placeholder="Category name" className="field-quiet -ml-2 text-lg font-semibold tracking-[-0.015em]" value={category.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          <input aria-label={`Description of ${label}`} placeholder="Add a short description" className="field-quiet -ml-2 text-sm text-ink-2" value={category.description} maxLength={400} onChange={(e) => set({ description: e.target.value })} />
          <IssueNotes issues={issues} targetId={category.id} />
        </div>
        <Menu trigger={<IconButton label={`Actions for ${label}`}><Ellipsis /></IconButton>}>
          <MenuItem disabled={index === 0} onSelect={() => update((c) => ({ ...c, categories: nudge(c.categories, category.id, -1) }))}><ArrowUp /> Move up</MenuItem>
          <MenuItem disabled={index === content.categories.length - 1} onSelect={() => update((c) => ({ ...c, categories: nudge(c.categories, category.id, 1) }))}><ArrowDown /> Move down</MenuItem>
          <MenuDivider />
          <MenuItem danger disabled={items.length > 0 || content.categories.length === 1} onSelect={() => update((c) => ({ ...c, categories: c.categories.filter((x) => x.id !== category.id) }))}>
            <Trash2 /> {items.length > 0 ? "Empty it first to delete" : "Delete category"}
          </MenuItem>
        </Menu>
      </div>
      {items.length > 0 && (
        <div aria-hidden="true" className={cn("mt-3 hidden gap-x-1 text-xs text-ink-3 sm:grid", COLUMNS)}>
          <span /><span className="pl-2">Deliverable</span><span className="pr-2 text-right">Price ({currencySymbol(content.currency)})</span><span className="pr-2 text-right">Effort</span><span className="pl-2">Inclusion</span><span />
        </div>
      )}
      <SortableContext items={items.map((d) => d.id)} strategy={verticalListSortingStrategy}>
        <ul className={cn("mt-1 border-line", items.length > 0 && "border-t")}>
          {items.map((item, i) => (
            <ItemRow key={item.id} {...rest} item={item} first={i === 0} last={i === items.length - 1} />
          ))}
        </ul>
      </SortableContext>
      <button type="button" onClick={onAdd} className="mt-1 flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-sm font-medium text-ink-2 hover:bg-sunken hover:text-ink">
        <Plus className="size-4" aria-hidden="true" /> Add deliverable<span className="sr-only"> to {label}</span>
      </button>
    </div>
  );
}

function ItemRow({ item, first, last, content, update, issues, expanded, setExpanded, onRemove, onDuplicate }: EditorProps & RowActions & { item: Deliverable; first: boolean; last: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const open = expanded === item.id;
  const label = item.title || "untitled deliverable";
  const set = (change: Partial<Deliverable>) => update((c) => ({ ...c, deliverables: patch(c.deliverables, item.id, change) }));
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative border-b border-line bg-paper", isDragging && "z-20 rounded-md border-transparent bg-surface shadow-float")}
      data-testid="deliverable-row"
    >
      <div className={cn("grid grid-cols-[1.75rem_minmax(0,1fr)_4rem] items-center gap-x-1 py-1.5", COLUMNS)}>
        <button ref={setActivatorNodeRef} {...attributes} {...listeners} type="button" aria-label={`Reorder ${label}`} className="flex h-8 w-7 cursor-grab touch-none items-center justify-center rounded-sm text-control hover:text-ink active:cursor-grabbing">
          <GripVertical className="size-4" aria-hidden="true" />
        </button>
        <input id={`title-${item.id}`} aria-label="Deliverable title" placeholder="Name this deliverable" className="field-quiet font-medium" value={item.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} />
        <div className="col-span-3 row-start-2 grid grid-cols-[1fr_1fr_1.2fr] gap-1 pl-7 sm:contents">
          <MoneyInput quiet aria-label={`Price of ${label}`} value={item.priceMinor} currency={content.currency} onChange={(priceMinor) => set({ priceMinor })} />
          <NumberInput quiet aria-label={`Effort for ${label}, in hours`} value={item.effortHours} min={0} max={5000} step={0.5} suffix="h" onChange={(effortHours) => set({ effortHours })} />
          <select
            aria-label={`Inclusion of ${label}`}
            className="field-quiet text-sm"
            value={inclusionOf(item)}
            onChange={(e) => {
              const v = e.target.value as Inclusion;
              set({ required: v === "required", suggested: v === "suggested" });
            }}
          >
            <option value="required" disabled={item.choiceGroupId !== null}>Required</option>
            <option value="suggested">Suggested</option>
            <option value="optional">Optional</option>
          </select>
        </div>
        <div className="col-start-3 row-start-1 flex justify-end sm:col-start-6">
          <IconButton label={`${open ? "Close" : "Edit"} details for ${label}`} aria-expanded={open} aria-controls={`panel-${item.id}`} onClick={() => setExpanded(open ? null : item.id)}>
            {open ? <ChevronUp /> : <PencilLine />}
          </IconButton>
          <Menu trigger={<IconButton label={`Actions for ${label}`}><Ellipsis /></IconButton>}>
            <MenuItem disabled={first} onSelect={() => update((c) => ({ ...c, deliverables: nudgeItem(c, item.id, -1) }))}><ArrowUp /> Move up</MenuItem>
            <MenuItem disabled={last} onSelect={() => update((c) => ({ ...c, deliverables: nudgeItem(c, item.id, 1) }))}><ArrowDown /> Move down</MenuItem>
            <MenuItem onSelect={() => onDuplicate(item)}><Copy /> Duplicate</MenuItem>
            <MenuDivider />
            <MenuItem danger onSelect={() => onRemove(item)}><Trash2 /> Delete</MenuItem>
          </Menu>
        </div>
      </div>
      <div className="pl-9 empty:hidden [&:has(ul)]:pb-2"><IssueNotes issues={issues} targetId={item.id} /></div>
      {open && <ItemPanel item={item} content={content} set={set} />}
    </li>
  );
}

function ItemPanel({ item, content, set }: { item: Deliverable; content: ProposalContent; set: (change: Partial<Deliverable>) => void }) {
  const candidates = content.deliverables.filter((d) => d.id !== item.id && !item.dependsOn.includes(d.id));
  return (
    <div id={`panel-${item.id}`} className="mb-3 ml-1 grid gap-4 rounded-lg border border-line bg-surface p-4 sm:ml-8 sm:grid-cols-3">
      <Field label="Summary" className="sm:col-span-3" hint="One line your client reads first.">
        {(p) => <input {...p} className="field" value={item.summary} maxLength={300} onChange={(e) => set({ summary: e.target.value })} />}
      </Field>
      <Field label="Details" className="sm:col-span-3">
        {(p) => <textarea {...p} className="field min-h-24 resize-y" placeholder="What is included, and what your client will receive" value={item.details} maxLength={3000} onChange={(e) => set({ details: e.target.value })} />}
      </Field>
      <Field label="Category">
        {(p) => <select {...p} className="field" value={item.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>{content.categories.map((c) => <option key={c.id} value={c.id}>{c.name || "Untitled category"}</option>)}</select>}
      </Field>
      <Field label="Impact" hint="Guides the budget plans.">
        {(p) => <select {...p} className="field" value={item.impact} onChange={(e) => set({ impact: e.target.value as Impact })}>{IMPACTS.map((i) => <option key={i} value={i}>{IMPACT_LABEL[i]}</option>)}</select>}
      </Field>
      <Field label="Choice group" hint={content.choiceGroups.length === 0 ? "Create one below to offer either-or options." : "Only one item in a group can be chosen."}>
        {(p) => (
          <select {...p} className="field" value={item.choiceGroupId ?? ""} disabled={content.choiceGroups.length === 0} onChange={(e) => set({ choiceGroupId: e.target.value || null, ...(e.target.value ? { required: false, suggested: item.suggested || item.required } : {}) })}>
            <option value="">None</option>
            {content.choiceGroups.map((g) => <option key={g.id} value={g.id}>{g.name || "Untitled group"}</option>)}
          </select>
        )}
      </Field>
      <div className="sm:col-span-3">
        <Field label="Needs" hint="Choosing this item adds these automatically. Options that would create a loop are unavailable.">
          {(p) => (
            <>
              {item.dependsOn.length > 0 && (
                <ul className="mb-2 flex flex-wrap gap-1.5">
                  {item.dependsOn.map((id) => {
                    const title = content.deliverables.find((d) => d.id === id)?.title || "Untitled item";
                    return (
                      <li key={id} className="inline-flex items-center gap-0.5 rounded-md bg-sunken py-0.5 pr-0.5 pl-2.5 text-sm">
                        {title}
                        <IconButton label={`Remove ${title}`} className="size-6" onClick={() => set({ dependsOn: item.dependsOn.filter((x) => x !== id) })}><X /></IconButton>
                      </li>
                    );
                  })}
                </ul>
              )}
              <select {...p} className="field" value="" disabled={candidates.length === 0} onChange={(e) => e.target.value && set({ dependsOn: [...item.dependsOn, e.target.value] })}>
                <option value="">{candidates.length === 0 ? "No other deliverables to add" : "Add a deliverable this needs"}</option>
                {candidates.map((d) => {
                  const loop = wouldCreateCycle(content.deliverables, item.id, d.id);
                  return <option key={d.id} value={d.id} disabled={loop}>{d.title || "Untitled item"}{loop ? " (would create a loop)" : ""}</option>;
                })}
              </select>
            </>
          )}
        </Field>
      </div>
    </div>
  );
}

function ChoiceGroups({ content, update, issues }: EditorProps) {
  const set = (id: string, change: Partial<ChoiceGroup>) => update((c) => ({ ...c, choiceGroups: patch(c.choiceGroups, id, change) }));
  return (
    <EditorSection
      title="Choice groups"
      about="For options that can't be combined, such as two care plans. Create a group, then assign deliverables to it."
      action={<Button size="sm" disabled={content.choiceGroups.length >= 10} onClick={() => update((c) => ({ ...c, choiceGroups: [...c.choiceGroups, { id: newId(), name: "", description: "", mode: "at_most_one" }] }))}><Plus /> Add group</Button>}
    >
      {content.choiceGroups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-3">No choice groups. Every optional deliverable can be combined.</p>
      ) : (
        <ul className="space-y-3">
          {content.choiceGroups.map((g) => {
            const members = content.deliverables.filter((d) => d.choiceGroupId === g.id);
            return (
              <li key={g.id} className="rounded-lg border border-line bg-surface p-4">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_2rem]">
                  <input aria-label="Group name" placeholder="Group name, such as Care plan" className="field font-medium" maxLength={120} value={g.name} onChange={(e) => set(g.id, { name: e.target.value })} />
                  <select aria-label={`Rule for ${g.name || "this group"}`} className="field" value={g.mode} onChange={(e) => set(g.id, { mode: e.target.value as ChoiceGroup["mode"] })}>
                    <option value="at_most_one">Choose one or none</option>
                    <option value="exactly_one">Must choose one</option>
                  </select>
                  <IconButton label={`Delete group ${g.name}`} onClick={() => update((c) => ({ ...c, choiceGroups: c.choiceGroups.filter((x) => x.id !== g.id), deliverables: c.deliverables.map((d) => (d.choiceGroupId === g.id ? { ...d, choiceGroupId: null } : d)) }))}><Trash2 /></IconButton>
                  <input aria-label={`Description of ${g.name || "this group"}`} placeholder="Help your client choose" className="field sm:col-span-2" maxLength={400} value={g.description} onChange={(e) => set(g.id, { description: e.target.value })} />
                </div>
                <p className="mt-2 text-sm text-ink-2">{members.length === 0 ? "Open a deliverable's details to add it here." : members.map((d) => d.title || "Untitled item").join(", ")}</p>
                <IssueNotes issues={issues} targetId={g.id} />
              </li>
            );
          })}
        </ul>
      )}
    </EditorSection>
  );
}
