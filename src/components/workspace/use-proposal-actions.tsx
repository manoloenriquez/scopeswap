"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { deleteProposalAction, duplicateProposalAction, replaceLinkAction, setArchivedAction } from "@/app/actions/workspace";
import { attempt } from "@/lib/attempt";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useToast } from "../ui/toast";

type Confirm = { title: string; body: string; label: string; run: () => void };

/** The actions shared by the proposal list and the proposal page, with one confirmation dialog. */
export function useProposalActions(): {
  pending: boolean;
  dialog: ReactNode;
  copyLink: (token: string) => void;
  duplicate: (id: string) => void;
  archive: (id: string, archived: boolean) => void;
  remove: (id: string, title: string) => void;
  replaceLink: (id: string) => void;
} {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const fail = (message: string) => toast(message, { tone: "error" });

  const archive = (id: string, archived: boolean) =>
    start(async () => {
      const result = await attempt(() => setArchivedAction(id, archived));
      if (!result.ok) return fail(result.message);
      toast(archived ? "Archived. Its client link is off unless it was accepted." : "Restored.", { action: { label: "Undo", run: () => archive(id, !archived) } });
    });

  return {
    pending,
    archive,
    copyLink: async (token) => {
      const url = `${location.origin}/p/${token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast("Link copied.");
      } catch {
        window.prompt("Copy this link:", url);
      }
    },
    duplicate: (id) =>
      start(async () => {
        const result = await attempt(() => duplicateProposalAction(id));
        if (!result.ok) return fail(result.message);
        toast("Duplicated as a draft.", { action: { label: "Edit", run: () => router.push(`/proposals/${result.id}/edit`) } });
      }),
    remove: (id, title) =>
      setConfirm({
        title: "Delete this proposal?",
        body: `"${title}" and its versions, messages and history will be removed for good. Its client link will stop working.`,
        label: "Delete proposal",
        run: () =>
          start(async () => {
            const result = await attempt(() => deleteProposalAction(id));
            if (!result.ok) return fail(result.message);
            toast("Proposal deleted.");
            router.push("/dashboard");
          }),
      }),
    replaceLink: (id) =>
      setConfirm({
        title: "Replace the client link?",
        body: "The current link stops working immediately. You will need to send the new one to your client.",
        label: "Replace link",
        run: () =>
          start(async () => {
            const result = await attempt(() => replaceLinkAction(id));
            if (!result.ok) return fail(result.message);
            toast("New link ready. The old one no longer works.");
          }),
      }),
    dialog: confirm && (
      <Dialog
        open
        onOpenChange={() => setConfirm(null)}
        title={confirm.title}
        description={confirm.body}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => { confirm.run(); setConfirm(null); }}>{confirm.label}</Button>
          </>
        }
      />
    ),
  };
}
