"use client";
import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className="z-40 min-w-48 animate-[rise-in_120ms_var(--ease-out)] rounded-lg border border-line bg-surface p-1 shadow-float">
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuItem({ onSelect, disabled, danger, asChild, children }: { onSelect?: () => void; disabled?: boolean; danger?: boolean; asChild?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu.Item
      asChild={asChild}
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-sm outline-none data-disabled:opacity-40 data-highlighted:bg-sunken [&_svg]:size-4 [&_svg]:text-ink-3",
        danger && "text-danger [&_svg]:text-danger",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}
export const MenuDivider = () => <DropdownMenu.Separator className="my-1 h-px bg-line" />;
