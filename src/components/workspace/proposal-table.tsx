"use client";
import { Archive, ArchiveRestore, Copy, Ellipsis, Eye, Link2, Pencil, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { formatMoney } from "@/domain/money";
import { STATUSES, type Status } from "@/domain/schema";
import { cn } from "@/lib/cn";
import { formatDayShort, relativeTime } from "@/lib/dates";
import type { ProposalRow } from "@/server/services";
import { Button, IconButton } from "../ui/button";
import { Menu, MenuDivider, MenuItem } from "../ui/menu";
import { STATUS_LABEL, StatusLabel } from "../ui/status";
import { useProposalActions } from "./use-proposal-actions";

type Filter = "all" | Status | "archived";
type Sort = "updated" | "value" | "expires" | "title";

export function ProposalTable({ rows, now }: { rows: ProposalRow[]; now: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const search = useRef<HTMLInputElement>(null);
  const actions = useProposalActions();
  const text = useDeferredValue(query).trim().toLowerCase();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || el.closest("input, textarea, select, [role=dialog], [role=menu]")) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const count = (f: Filter) => rows.filter((r) => matches(r, f)).length;
  const filters: Filter[] = ["all", ...STATUSES, "archived"];
  const shown = rows
    .filter((r) => matches(r, filter) && (text === "" || `${r.title} ${r.client}`.toLowerCase().includes(text)))
    .sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "value") return b.valueMinor - a.valueMinor;
      if (sort === "expires") return (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999");
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  return (
    <section aria-label="All proposals" className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input ref={search} type="search" aria-label="Search proposals" aria-keyshortcuts="/" placeholder="Search by project or client" className="field pl-9!" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQuery("")} />
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          Sort by
          <select className="field w-auto" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="updated">Last updated</option>
            <option value="value">Value</option>
            <option value="expires">Expiry date</option>
            <option value="title">Title</option>
          </select>
        </label>
      </div>
      <div className="-mx-4 mt-3 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:px-0" role="group" aria-label="Filter by status">
        <div className="flex w-max gap-1">
          {filters.map((f) => {
            const n = count(f);
            if (n === 0 && f !== "all" && f !== filter) return null;
            return (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors", filter === f ? "bg-ink text-white" : "text-ink-2 hover:bg-sunken")}>
                {f === "all" ? "All" : f === "archived" ? "Archived" : STATUS_LABEL[f]}
                <span className={filter === f ? "text-white/70" : "text-ink-3"}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="sr-only" aria-live="polite">{shown.length} proposals shown</p>
      {shown.length === 0 ? (
        <Empty none={rows.length === 0} onClear={() => { setFilter("all"); setQuery(""); }} />
      ) : (
        <ul className="mt-3 border-t border-line">
          {shown.map((r) => (
            <li key={r.id} className="group relative grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-4 border-b border-line py-3 transition-colors hover:bg-surface md:grid-cols-[minmax(0,1fr)_7rem_8.5rem_6.5rem_2rem] md:gap-x-5" data-testid="proposal-row">
              <div className="min-w-0 md:pl-1">
                <Link href={r.status === "draft" ? `/proposals/${r.id}/edit` : `/proposals/${r.id}`} className="block truncate font-semibold tracking-[-0.01em] after:absolute after:inset-0">
                  {r.title || "Untitled proposal"}
                </Link>
                <p className="truncate text-sm text-ink-2">
                  {r.client || "No client yet"}
                  {r.hasUnpublishedChanges && <span className="text-caution"> · Unpublished changes</span>}
                </p>
                <StatusLabel status={r.status} className="mt-1 md:hidden" />
              </div>
              <StatusLabel status={r.status} className="max-md:hidden" />
              <p className="text-right">
                <span className="block font-medium">{formatMoney(r.valueMinor, r.currency)}</span>
                <span className="block text-xs text-ink-3">{r.status === "accepted" ? "accepted" : r.valueMinor === r.fullMinor ? "full scope" : `up to ${formatMoney(r.fullMinor, r.currency)}`}</span>
              </p>
              <p className="text-sm text-ink-3 max-md:hidden">
                {r.expiresOn && (r.status === "published" || r.status === "viewed") ? `Until ${formatDayShort(r.expiresOn)}` : relativeTime(r.updatedAt, now)}
              </p>
              <div className="relative z-10 flex justify-end">
                <Menu trigger={<IconButton label={`Actions for ${r.title || "untitled proposal"}`} disabled={actions.pending}><Ellipsis /></IconButton>}>
                  {(r.status !== "accepted" || r.hasUnpublishedChanges) && <MenuItem asChild><Link href={`/proposals/${r.id}/edit`}><Pencil /> Edit</Link></MenuItem>}
                  <MenuItem asChild><Link href={`/proposals/${r.id}/preview`}><Eye /> Preview as client</Link></MenuItem>
                  {r.shareToken && (!r.archived || r.status === "accepted") && <MenuItem onSelect={() => actions.copyLink(r.shareToken!)}><Link2 /> Copy client link</MenuItem>}
                  <MenuItem onSelect={() => actions.duplicate(r.id)}><Copy /> Duplicate</MenuItem>
                  <MenuDivider />
                  <MenuItem onSelect={() => actions.archive(r.id, !r.archived)}>{r.archived ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}</MenuItem>
                  {!r.hasAcceptance && <MenuItem danger onSelect={() => actions.remove(r.id, r.title || "Untitled proposal")}><Trash2 /> Delete</MenuItem>}
                </Menu>
              </div>
            </li>
          ))}
        </ul>
      )}
      {actions.dialog}
    </section>
  );
}

const matches = (r: ProposalRow, f: Filter) => (f === "archived" ? r.archived : !r.archived && (f === "all" || r.status === f));

function Empty({ none, onClear }: { none: boolean; onClear: () => void }) {
  return (
    <div className="mt-3 rounded-lg border border-dashed border-line-strong px-6 py-14 text-center">
      <p className="font-semibold">{none ? "No proposals yet" : "No proposals match"}</p>
      <p className="mt-1 text-ink-2">{none ? "Create one to start shaping a project with your client." : "Try another word or clear the filters."}</p>
      {!none && <Button className="mt-4" onClick={onClear}>Clear filters</Button>}
    </div>
  );
}
