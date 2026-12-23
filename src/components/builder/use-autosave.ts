"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveDraftAction } from "@/app/actions/workspace";
import type { ProposalContent } from "@/domain/schema";
import { attempt } from "@/lib/attempt";

export type SaveState = { kind: "saved" | "pending" | "saving" } | { kind: "error"; message: string } | { kind: "blocked"; message: string };

/**
 * Saves shortly after typing stops, one request at a time and always the latest content.
 * Each save names the revision it builds on, so a second tab is told instead of overwritten.
 */
export function useAutosave(id: string, content: ProposalContent, initialRevision: number) {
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

  // Leaving within the delay still saves. Closing the tab asks first.
  useEffect(() => () => void flush(), [flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current !== saved.current && !blocked.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { state, flush, revision };
}
