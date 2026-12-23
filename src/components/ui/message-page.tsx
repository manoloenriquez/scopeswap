import type { ReactNode } from "react";
import { LogoMark } from "./logo";

export function MessagePage({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <LogoMark size={32} />
      <h1 className="mt-6 text-2xl font-semibold tracking-[-0.03em]">{title}</h1>
      <div className="mt-2 text-ink-2">{children}</div>
      {action && <div className="mt-6 flex gap-2">{action}</div>}
    </main>
  );
}
