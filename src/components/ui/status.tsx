import type { Status } from "@/domain/schema";
import { cn } from "@/lib/cn";

export const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft",
  published: "Published",
  viewed: "Viewed",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
};

/** Shape carries the meaning as well as color: empty, half, full, check, cross, clock. */
function Glyph({ status }: { status: Status }) {
  const ring = <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />;
  switch (status) {
    case "draft":
      return <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2.1" />;
    case "published":
      return ring;
    case "viewed":
      return (<>{ring}<path d="M7 3.75a3.25 3.25 0 0 1 0 6.5z" fill="currentColor" /></>);
    case "accepted":
      return (<><circle cx="7" cy="7" r="6" fill="currentColor" /><path d="m4.4 7.2 1.8 1.8 3.4-3.7" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>);
    case "declined":
      return (<>{ring}<path d="m5.2 5.2 3.6 3.6m0-3.6L5.2 8.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></>);
    case "expired":
      return (<>{ring}<path d="M7 4.2V7l1.8 1.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>);
  }
}

const TONES: Record<Status, string> = {
  draft: "text-ink-3",
  published: "text-ink-2",
  viewed: "text-accent",
  accepted: "text-positive",
  declined: "text-danger",
  expired: "text-caution",
};

export function StatusLabel({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap", TONES[status], className)}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <Glyph status={status} />
      </svg>
      {STATUS_LABEL[status]}
    </span>
  );
}
