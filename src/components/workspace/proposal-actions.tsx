"use client";
import { Archive, ArchiveRestore, Copy, Ellipsis, ExternalLink, Eye, FilePlus2, Pencil, Printer, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { openRevisionAction } from "@/app/actions/workspace";
import { attempt } from "@/lib/attempt";
import { Button, buttonClass, IconButton } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Menu, MenuDivider, MenuItem } from "../ui/menu";
import { useToast } from "../ui/toast";
import { useProposalActions } from "./use-proposal-actions";

export function ProposalHeaderActions({ id, title, locked, dirty, archived, canDelete }: { id: string; title: string; locked: boolean; dirty: boolean; archived: boolean; canDelete: boolean }) {
  const actions = useProposalActions();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/proposals/${id}/preview`} className={buttonClass()}><Eye /> Preview</Link>
      {locked ? (
        <ReviseButton id={id} from={{}} dirty={dirty} variant="primary"><FilePlus2 /> New revision</ReviseButton>
      ) : (
        <Link href={`/proposals/${id}/edit`} className={buttonClass("primary")}><Pencil /> Edit</Link>
      )}
      <Menu trigger={<IconButton label="More actions" className="size-9"><Ellipsis /></IconButton>}>
        <MenuItem asChild><a href={`/proposals/${id}/print`} target="_blank" rel="noreferrer"><Printer /> Save as PDF</a></MenuItem>
        <MenuItem onSelect={() => actions.duplicate(id)}><Copy /> Duplicate</MenuItem>
        <MenuDivider />
        <MenuItem onSelect={() => actions.archive(id, !archived)}>{archived ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}</MenuItem>
        {canDelete && <MenuItem danger onSelect={() => actions.remove(id, title || "Untitled proposal")}><Trash2 /> Delete</MenuItem>}
      </Menu>
      {actions.dialog}
    </div>
  );
}

/** Opens a new draft from a version or a client's configuration. Asks first if a draft would be lost. */
export function ReviseButton({ id, from, dirty, quiet, variant, className, children }: { id: string; from: { versionId?: string; configurationId?: string; keepDraft?: boolean }; dirty: boolean; quiet?: boolean; variant?: "primary"; className?: string; children: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const run = () => {
    setAsking(false);
    start(async () => {
      const result = await attempt(() => openRevisionAction(id, from));
      if (result && !result.ok) toast(result.message, { tone: "error" });
    });
  };
  return (
    <>
      <Button variant={variant ?? (quiet ? "ghost" : "secondary")} size={variant ? "md" : "sm"} className={className} pending={pending} onClick={() => (dirty ? setAsking(true) : run())}>{children}</Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Replace your current draft?"
        description="You have unpublished changes. Starting from here replaces them. Published versions are not affected."
        footer={<><Button onClick={() => setAsking(false)}>Keep my draft</Button><Button variant="danger" onClick={run}>Replace draft</Button></>}
      />
    </>
  );
}

export function SharePanel({ id, token, disabled }: { id: string; token: string; disabled: boolean }) {
  const actions = useProposalActions();
  if (disabled) {
    return <section><h2 className="font-semibold">Client link</h2><p className="mt-2 text-sm text-ink-3">Off while this proposal is archived.</p></section>;
  }
  return (
    <section aria-labelledby="share">
      <h2 id="share" className="font-semibold">Client link</h2>
      <p className="mt-1 text-sm text-ink-3">Anyone with this link can view and decide.</p>
      <input readOnly aria-label="Client link path" className="field mt-3 text-sm text-ink-2" value={`/p/${token}`} onFocus={(e) => e.currentTarget.select()} />
      <div className="mt-2 flex items-center gap-1">
        <Button size="sm" onClick={() => actions.copyLink(token)}><Copy /> Copy link</Button>
        <a href={`/p/${token}`} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm")}><ExternalLink /> Open</a>
        <IconButton label="Replace link" className="ml-auto" disabled={actions.pending} onClick={() => actions.replaceLink(id)}><RefreshCw /></IconButton>
      </div>
      {actions.dialog}
    </section>
  );
}
