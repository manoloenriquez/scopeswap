"use client";
import type { ReactNode } from "react";
import type { PublishIssue } from "@/domain/publish-checks";
import type { ProposalContent } from "@/domain/schema";

export interface EditorProps {
  content: ProposalContent;
  update: (change: (c: ProposalContent) => ProposalContent) => void;
  issues: PublishIssue[];
  today: string;
}

/** Works on plain http over a local network too, where crypto.randomUUID is unavailable. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

export const patch = <T extends { id: string }>(items: T[], id: string, change: Partial<T>) => items.map((x) => (x.id === id ? { ...x, ...change } : x));

/** Swaps an item with its neighbor. Returns the same array at either end. */
export function nudge<T extends { id: string }>(items: T[], id: string, by: -1 | 1): T[] {
  const from = items.findIndex((x) => x.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export function EditorSection({ title, about, action, children }: { title: string; about?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line py-7 first:border-t-0 first:pt-0">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {about && <p className="mt-0.5 max-w-[62ch] text-sm text-ink-2">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function IssueNotes({ issues, targetId }: { issues: PublishIssue[]; targetId: string }) {
  const mine = issues.filter((i) => i.targetId === targetId);
  if (mine.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {mine.map((i) => <li key={i.message} className={i.severity === "error" ? "text-danger" : "text-caution"}>{i.message}</li>)}
    </ul>
  );
}
