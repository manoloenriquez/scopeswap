"use client";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { saveDraftAction } from "@/app/actions/workspace";
import type { ProposalContent } from "@/domain/schema";
import { attempt } from "@/lib/attempt";
import { useToast } from "../ui/toast";

export type SaveState = { kind: "saved" | "pending" | "saving" } | { kind: "error"; message: string } | { kind: "blocked"; message: string };

/**
 * Saves shortly after typing stops, one request at a time and always the latest content.
 * Each save names the revision it builds on, so a second tab is told instead of overwritten.
 */
export function useAutosave(id: string, content: ProposalContent, initialRevision: number) {
  const toast = useToast();
  const [state, setState] = useState<SaveState>({ kind: "saved" });
  const latest = useRef(content);
  const saved = useRef(content);
  const revision = useRef(initialRevision);
  const running = useRef<Promise<boolean> | null>(null);
  const blocked = useRef(false);

  const flush = useCallback((): Promise<boolean> => {
    const loop = async () => {
      while (latest.current !== saved.current) {
        if (blocked.current) return false;
        const snapshot = latest.current;
        setState({ kind: "saving" });
        const result = await attempt(() => saveDraftAction(id, snapshot, revision.current));
        if (!result.ok) {
          const fatal = "reason" in result && result.reason !== "invalid";
          blocked.current = fatal;
          setState({ kind: fatal ? "blocked" : "error", message: result.message });
          return false;
        }
        revision.current = result.revision;
        saved.current = snapshot;
      }
      if (!blocked.current) setState({ kind: "saved" });
      return !blocked.current;
    };
    running.current ??= loop().finally(() => { running.current = null; });
    return running.current;
  }, [id]);

  useEffect(() => {
    latest.current = content;
    if (content === saved.current || blocked.current) return;
    setState((s) => (s.kind === "saving" ? s : { kind: "pending" }));
    const timer = setTimeout(() => void flush(), 700);
    return () => clearTimeout(timer);
  }, [content, flush]);

  const abandoned = useRef(false);
  const isDirty = useCallback(() => latest.current !== saved.current && !abandoned.current, []);
  /** The person chose to lose what is unsaved, so stop guarding it. */
  const abandon = useCallback(() => { abandoned.current = true; blocked.current = true; }, []);

  // Links wait for the save (see useLeaveGuard). The browser's Back button cannot, so a failure is reported afterwards.
  useEffect(
    () => () => {
      if (!isDirty()) return;
      void flush().then((ok) => { if (!ok) toast("Your last changes to the proposal could not be saved.", { tone: "error" }); });
    },
    [flush, isDirty, toast],
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (isDirty()) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  return { state, flush, revision, isDirty, abandon };
}

/** Holds back a click on any in-app link while there is unsaved work, and hands over where it was going. */
export function useLeaveGuard(isDirty: () => boolean, onLeave: (href: string) => void) {
  const handler = useEffectEvent((e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target instanceof Element ? e.target.closest("a") : null;
    if (!link?.href || (link.target && link.target !== "_self") || link.origin !== location.origin || link.pathname === location.pathname) return;
    if (!isDirty()) return;
    e.preventDefault();
    e.stopPropagation();
    onLeave(link.pathname + link.search);
  });
  useEffect(() => {
    const listen = (e: MouseEvent) => handler(e);
    window.addEventListener("click", listen, true);
    return () => window.removeEventListener("click", listen, true);
  }, []);
}
