"use client";
import { Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "../ui/button";

/** Opens the print dialog once fonts are ready, and stays available if it was dismissed. */
export function PrintBar() {
  useEffect(() => {
    let live = true;
    void document.fonts.ready.then(() => { if (live) setTimeout(() => window.print(), 250); });
    return () => { live = false; };
  }, []);
  return (
    <div className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sunken px-4 py-3 print:hidden">
      <p className="text-sm text-ink-2">In the print dialog, choose &ldquo;Save as PDF&rdquo; as the destination.</p>
      <Button variant="primary" onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
    </div>
  );
}
