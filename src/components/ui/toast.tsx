"use client";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

interface Toast {
  id: number;
  message: string;
  tone: "neutral" | "error";
  action?: { label: string; run: () => void };
}
type Show = (message: string, options?: { tone?: Toast["tone"]; action?: Toast["action"] }) => void;

const ToastContext = createContext<Show>(() => {});
export const useToast = () => useContext(ToastContext);

/** One message at a time. A new one replaces the last, so rapid clicks never stack up. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [held, setHeld] = useState(false);
  const next = useRef(0);
  const show = useCallback<Show>((message, options) => {
    setHeld(false);
    setToast({ id: ++next.current, message, tone: options?.tone ?? "neutral", action: options?.action });
  }, []);

  useEffect(() => {
    if (!toast || held) return;
    const timer = setTimeout(() => setToast(null), 3500 + toast.message.length * 45);
    return () => clearTimeout(timer);
  }, [toast, held]);

  return (
    <ToastContext value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--toast-offset,0px)+1rem)] z-[60] flex justify-center px-4 print:hidden">
        <AnimatePresence mode="popLayout">
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6, transition: { duration: 0.12 } }}
              transition={{ type: "spring", duration: 0.35, bounce: 0.1 }}
              onPointerEnter={() => setHeld(true)}
              onPointerLeave={() => setHeld(false)}
              onFocus={() => setHeld(true)}
              onBlur={() => setHeld(false)}
              className="pointer-events-auto flex max-w-lg items-center gap-1 rounded-lg bg-ink py-1.5 pr-1.5 pl-4 text-sm text-white shadow-float"
            >
              <p className="py-1.5 pr-2">
                {toast.tone === "error" && <span className="font-semibold text-[#ffb4aa]">Problem: </span>}
                {toast.message}
              </p>
              {toast.action && (
                <button
                  type="button"
                  className="rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap hover:bg-white/12 focus-visible:outline-white"
                  onClick={() => {
                    toast.action!.run();
                    setToast(null);
                  }}
                >
                  {toast.action.label}
                </button>
              )}
              <button type="button" aria-label="Dismiss" className="rounded-md p-2 text-white/65 hover:bg-white/12 hover:text-white focus-visible:outline-white" onClick={() => setToast(null)}>
                <X className="size-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}
