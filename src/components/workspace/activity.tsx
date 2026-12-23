import Link from "next/link";
import { relativeTime } from "@/lib/dates";
import type { ActivityRecord, ActivityType } from "@/server/records";

const VERB: Record<ActivityType, string> = {
  created: "Created",
  duplicated: "Duplicated",
  published: "Published",
  viewed: "Viewed by client",
  configuration_sent: "Configuration received",
  accepted: "Accepted",
  declined: "Declined",
  archived: "Archived",
  restored: "Restored",
  revision_opened: "Revision started",
  link_replaced: "Share link replaced",
};

export function ActivityList({ items, now, showProposal }: { items: ActivityRecord[]; now: string; showProposal?: boolean }) {
  if (items.length === 0) return <p className="text-sm text-ink-3">Nothing yet. Publishing, views and decisions will show up here.</p>;
  return (
    <ol className="space-y-4">
      {items.map((a) => (
        <li key={a.id} className="relative text-sm">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{VERB[a.type]}</span>
            <time dateTime={a.createdAt} className="shrink-0 text-xs text-ink-3">{relativeTime(a.createdAt, now)}</time>
          </p>
          {showProposal && <Link href={`/proposals/${a.proposalId}`} className="block truncate text-ink-2 underline-offset-2 hover:text-ink hover:underline">{a.proposalTitle || "Untitled proposal"}</Link>}
          {a.detail && <p className="line-clamp-2 text-ink-3">{a.detail}</p>}
        </li>
      ))}
    </ol>
  );
}
