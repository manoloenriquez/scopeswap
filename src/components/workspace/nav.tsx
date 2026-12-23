"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const LINKS = [
  { href: "/dashboard", label: "Proposals", match: ["/dashboard", "/proposals"] },
  { href: "/settings", label: "Settings", match: ["/settings"] },
];

export function WorkspaceNav() {
  const path = usePathname();
  return (
    <nav aria-label="Workspace" data-wide={path.endsWith("/edit") || undefined} className="flex gap-1">
      {LINKS.map((l) => {
        const active = l.match.some((m) => path.startsWith(m));
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors", active ? "bg-sunken text-ink" : "text-ink-2 hover:text-ink")}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
