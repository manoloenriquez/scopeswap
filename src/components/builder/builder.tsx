"use client";
import { ArrowLeft, Check, CircleAlert, Copy, ExternalLink, Eye, LoaderCircle, Send, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Tabs } from "radix-ui";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { publishAction } from "@/app/actions/workspace";
import { formatMoney } from "@/domain/money";
import { quote } from "@/domain/quote";
import { checkPublishable, type BuilderSection, type PublishIssue } from "@/domain/publish-checks";
import type { ProposalContent, Studio } from "@/domain/schema";
import { suggestedSelection } from "@/domain/selection";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/cn";
import { formatDay, plural } from "@/lib/dates";
import { toPublicContent, type PublicProposal } from "@/server/views";
import { Configurator } from "../configurator/configurator";
import { Button, buttonClass } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useToast } from "../ui/toast";
import { useProposalActions } from "../workspace/use-proposal-actions";
import { BasicsEditor, PaymentsEditor, PricingEditor, TermsEditor } from "./other-editors";
import { ScopeEditor } from "./scope-editor";
import type { EditorProps } from "./shared";
import { useAutosave, useLeaveGuard, type SaveState } from "./use-autosave";

const TABS: { key: BuilderSection; label: string; Editor: (p: EditorProps) => React.ReactNode }[] = [
  { key: "basics", label: "Basics", Editor: BasicsEditor },
  { key: "scope", label: "Scope", Editor: ScopeEditor },
  { key: "pricing", label: "Pricing", Editor: PricingEditor },
  { key: "payments", label: "Payments", Editor: PaymentsEditor },
  { key: "terms", label: "Terms", Editor: TermsEditor },
];

export function Builder({ id, initial, revision, studio, liveVersion, revising, today, initialTab }: {
  id: string;
  initial: ProposalContent;
  revision: number;
  studio: Studio;
  liveVersion: number | null;
  /** An accepted version stays in force until this draft is published. */
  revising: boolean;
  today: string;
  initialTab: BuilderSection;
}) {
  const router = useRouter();
  const toast = useToast();
  const [content, setContent] = useState(initial);
  const [tab, showTab] = useState<BuilderSection>(initialTab);
  // The tab lives in the address, so a reload or a shared bookmark comes back to it.
  const setTab = (next: BuilderSection) => {
    showTab(next);
    window.history.replaceState(null, "", next === "basics" ? location.pathname : `?tab=${next}`);
  };
  const [dialog, setDialog] = useState<"closed" | "review" | "done">("closed");
  const [version, setVersion] = useState(liveVersion);
  const [token, setToken] = useState("");
  const [pending, start] = useTransition();
  const save = useAutosave(id, content, revision);
  const checked = useDeferredValue(content);
  const issues = useMemo(() => checkPublishable(checked, today), [checked, today]);
  const errors = issues.filter((i) => i.severity === "error");
  const editor: EditorProps = { content, update: (change) => setContent(change), issues, today };

  const review = () =>
    start(async () => {
      if (await save.flush()) setDialog("review");
      else toast("Your latest changes aren't saved yet. Resolve that before publishing.", { tone: "error" });
    });
  const [leaving, setLeaving] = useState<string | null>(null);
  const leave = (href: string) =>
    start(async () => {
      if (await save.flush()) router.push(href);
      else setLeaving(href);
    });
  useLeaveGuard(save.isDirty, leave);
  const publish = () =>
    start(async () => {
      const result = await attempt(() => publishAction(id, save.revision.current));
      if (!result.ok) return toast(result.message, { tone: "error" });
      save.revision.current = result.revision;
      setVersion(result.versionNumber);
      setToken(result.shareToken);
      setDialog("done");
    });

  return (
    <div>
      <div className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-8">
          <Link href={version ? `/proposals/${id}` : "/dashboard"} aria-label="Back" className="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-sunken"><ArrowLeft className="size-4" /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate leading-tight font-semibold">{content.title || "Untitled proposal"}</h1>
            <SaveStatus state={save.state} version={version} onRetry={() => void save.flush()} onDiscard={() => { save.abandon(); location.reload(); }} />
          </div>
          <Button onClick={() => leave(`/proposals/${id}/preview`)} disabled={pending}><Eye /> <span className="max-sm:sr-only">Preview</span></Button>
          <Button variant="primary" onClick={review} disabled={pending || save.state.kind === "blocked"}><Send /> Publish</Button>
        </div>
      </div>
      {revising && (
        <p className="border-b border-line bg-sunken px-4 py-2.5 text-center text-sm text-ink-2">
          You are preparing a revision. Your client keeps seeing the accepted version until you publish.
        </p>
      )}

      <div className="mx-auto grid max-w-[1480px] gap-x-10 px-4 sm:px-8 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <Tabs.Root value={tab} onValueChange={(v) => setTab(v as BuilderSection)} className="min-w-0 pt-5 pb-28">
          <Tabs.List aria-label="Proposal sections" className="-mx-4 mb-7 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
            {TABS.map(({ key, label }) => {
              const count = errors.filter((i) => i.section === key).length;
              return (
                <Tabs.Trigger key={key} value={key} className="-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 border-transparent px-3 text-sm font-medium text-ink-2 -outline-offset-2 transition-colors hover:text-ink data-[state=active]:border-ink data-[state=active]:text-ink">
                  {label}
                  {count > 0 && <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-danger/12 px-1 text-xs text-danger" title={plural(count, "thing") + " to fix"}>{count}<span className="sr-only"> to fix</span></span>}
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>
          {TABS.map(({ key, Editor }) => (
            <Tabs.Content key={key} value={key} className="outline-none" tabIndex={-1}><Editor {...editor} /></Tabs.Content>
          ))}
        </Tabs.Root>
        <LivePreview content={checked} studio={studio} today={today} />
      </div>

      <Dialog
        open={dialog === "review"}
        onOpenChange={(o) => !pending && setDialog(o ? "review" : "closed")}
        title={errors.length > 0 ? "Not ready to publish" : `Publish version ${(version ?? 0) + 1}?`}
        description={
          errors.length > 0
            ? `${plural(errors.length, "thing needs", "things need")} attention first.`
            : version ? `Your client's link will show this version, and version ${version} can no longer be accepted.` : "You will get a private link to send to your client."
        }
        footer={errors.length > 0 ? <Button onClick={() => setDialog("closed")}>Back to editing</Button> : <><Button onClick={() => setDialog("closed")}>Cancel</Button><Button variant="primary" onClick={publish} pending={pending}>{pending ? "Publishing…" : "Publish"}</Button></>}
      >
        {errors.length === 0 && <PublishFacts content={content} today={today} />}
        <IssueList issues={issues} onOpen={(section) => { setTab(section); setDialog("closed"); }} />
      </Dialog>
      <Dialog
        open={leaving !== null}
        onOpenChange={(o) => !o && setLeaving(null)}
        title="Leave without saving?"
        description="Your latest changes could not be saved. If you leave now, they are lost."
        footer={<><Button onClick={() => setLeaving(null)}>Keep editing</Button><Button variant="danger" onClick={() => { save.abandon(); router.push(leaving!); }}>Leave without saving</Button></>}
      />
      <Published open={dialog === "done"} onClose={() => setDialog("closed")} id={id} token={token} version={version ?? 1} />
    </div>
  );
}

function SaveStatus({ state, version, onRetry, onDiscard }: { state: SaveState; version: number | null; onRetry: () => void; onDiscard: () => void }) {
  const suffix = version ? ` · Version ${version} is live` : " · Not published";
  if (state.kind === "error" || state.kind === "blocked") {
    return (
      <p role="alert" className="text-sm text-danger">
        {state.message}{" "}
        <button type="button" className="rounded-sm font-semibold underline underline-offset-2" onClick={state.kind === "error" ? onRetry : onDiscard}>{state.kind === "error" ? "Try again" : "Discard and reload"}</button>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1 text-sm text-ink-3" role="status">
      {state.kind === "saved" ? <Check className="size-3.5" aria-hidden="true" /> : <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />}
      <span className="truncate"><span data-testid="save-state">{state.kind === "saved" ? "Saved" : "Saving…"}</span>{suffix}</span>
    </p>
  );
}

function PublishFacts({ content, today }: { content: ProposalContent; today: string }) {
  const q = quote(content, suggestedSelection(content).ids, today);
  const facts = [
    ["Client", [content.client.name, content.client.company].filter(Boolean).join(", ")],
    ["Suggested total", formatMoney(q.price.totalMinor, content.currency)],
    ["Estimated delivery", formatDay(q.schedule.deliverOn)],
    ["Valid until", content.expiresOn ? formatDay(content.expiresOn) : "No expiry"],
  ];
  return (
    <dl className="divide-y divide-line rounded-lg border border-line text-sm">
      {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-3.5 py-2.5"><dt className="text-ink-2">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
    </dl>
  );
}

function IssueList({ issues, onOpen }: { issues: PublishIssue[]; onOpen: (s: BuilderSection) => void }) {
  if (issues.length === 0) return null;
  const sorted = [...issues].sort((a, b) => a.severity.localeCompare(b.severity));
  return (
    <ul className="mt-4 space-y-1">
      {sorted.map((i, n) => (
        <li key={n}>
          <button type="button" onClick={() => onOpen(i.section)} className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-sunken">
            {i.severity === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Must fix" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-caution" aria-label="Worth checking" />}
            <span className="flex-1">{i.message}</span>
            <span className="text-ink-3">{TABS.find((t) => t.key === i.section)!.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Published({ open, onClose, id, token, version }: { open: boolean; onClose: () => void; id: string; token: string; version: number }) {
  const { copyLink } = useProposalActions();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Version ${version} is live`}
      description="Send this link to your client. Anyone who has it can view and decide."
      footer={<><Link href={`/proposals/${id}`} className={buttonClass("ghost")}>Go to overview</Link><a href={`/p/${token}`} target="_blank" rel="noreferrer" className={buttonClass()}><ExternalLink /> Open</a><Button variant="primary" onClick={() => copyLink(token)}><Copy /> Copy link</Button></>}
    >
      <input readOnly aria-label="Client link path" data-testid="share-path" className="field text-sm" value={`/p/${token}`} onFocus={(e) => e.currentTarget.select()} />
    </Dialog>
  );
}

/** The client's real page at phone width. Interactive, so tradeoffs can be tried while editing. */
function LivePreview({ content, studio, today }: { content: ProposalContent; studio: Studio; today: string }) {
  const proposal: PublicProposal = useMemo(
    () => ({ versionId: "draft", versionNumber: 0, publishedAt: today, status: "published", today, studio, content: toPublicContent(content), acceptance: null }),
    [content, studio, today],
  );
  // Structural edits restart the preview from the suggested scope. Text and price edits keep it as is.
  const shape = content.deliverables.map((d) => [d.id, d.required, d.suggested, d.choiceGroupId, ...d.dependsOn].join()).join("|") + content.choiceGroups.map((g) => g.id + g.mode).join();
  return (
    <aside aria-label="Live preview" className="sticky top-[4.75rem] hidden h-[calc(100dvh-8.5rem)] flex-col py-5 xl:flex">
      <p className="mb-2 flex items-center justify-between text-sm text-ink-3"><span className="font-medium text-ink-2">Live preview</span>As seen on a phone</p>
      <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-line-strong bg-paper")}>
        <Configurator key={shape} proposal={proposal} />
      </div>
    </aside>
  );
}
