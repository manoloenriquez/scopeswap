"use client";
import { ChevronUp } from "lucide-react";
import { MotionConfig } from "motion/react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { isCurrentAction, recordViewAction } from "@/app/actions/client";
import { formatMoney } from "@/domain/money";
import { accentStyle } from "@/lib/color";
import { formatDay, formatDayShort, plural } from "@/lib/dates";
import type { PublicProposal } from "@/server/views";
import { AnimatedMoney } from "../ui/animated-money";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { BudgetSection } from "./budget-section";
import { CompareDialog } from "./compare-dialog";
import { DecisionDialog, type Decision } from "./decision-dialogs";
import { PaymentTable, Prose } from "./proposal-document";
import { ScopeSection } from "./scope-section";
import { StudioMark } from "./studio-mark";
import { BudgetLine, ScopeBar, Summary } from "./summary";
import { loadStored, useConfiguration } from "./use-configuration";

const never = () => () => {};

/**
 * The client's page. With a token it is live. Without one it is a preview: every control
 * works, but nothing is stored or sent. Layout follows its container rather than the
 * window, so the builder can show the true phone layout beside the editor.
 */
export function Configurator({ proposal, token = null }: { proposal: PublicProposal; token?: string | null }) {
  // The server cannot know what this browser saved, so restore it once the page is live.
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const restore = hydrated && token !== null;
  return (
    <MotionConfig reducedMotion="user">
      <Page key={restore ? `live-${proposal.versionId}` : "first"} proposal={proposal} token={token} restore={restore} />
    </MotionConfig>
  );
}

function Page({ proposal, token, restore }: { proposal: PublicProposal; token: string | null; restore: boolean }) {
  const [stored] = useState(() => (restore ? loadStored(proposal) : null));
  const c = useConfiguration(proposal, stored, restore);
  const { content, studio, status } = proposal;
  const [decision, setDecision] = useState<{ kind: Decision; message: string } | null>(null);
  const [comparing, setComparing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const accent = accentStyle(studio.accentColor);
  const open = status === "published" || status === "viewed";

  useEffect(() => {
    if (restore && token) void recordViewAction(token, proposal.versionId).catch(() => {});
  }, [restore, token, proposal.versionId]);

  // Coming back to an old tab is when a stale version matters, so that is when to check.
  useEffect(() => {
    if (!restore || !token) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      isCurrentAction(token, proposal.versionId, status, proposal.today).then((ok) => setOutdated(!ok), () => {});
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [restore, token, proposal.versionId, proposal.today, status]);

  const decide = (kind: Decision, message = "") => {
    setReviewing(false);
    setDecision({ kind, message });
  };
  const actions = {
    canDecide: open,
    accept: () => decide("accept"),
    decline: () => decide("decline"),
    send: () => decide("send"),
    compare: () => { setReviewing(false); setComparing(true); },
  };
  const printHref = token ? `/p/${token}/print?items=${c.selection.ids.join(",")}` : null;
  const askAboutBudget = () =>
    decide("send", c.budgetMinor === null ? "" : `Our budget is ${formatMoney(c.budgetMinor, content.currency)}. Is there a way to phase the project so the first part fits?`);

  return (
    <div className="@container min-h-full" style={accent}>
      <div className="mx-auto max-w-[1160px] px-5 @2xl:px-10">
        <header className="flex items-center justify-between gap-4 py-5 @2xl:py-7">
          <StudioMark studio={studio} />
          {content.expiresOn && open && <p className="text-right text-sm text-ink-2">Valid until {formatDay(content.expiresOn)}</p>}
        </header>

        {outdated && (
          <Notice tone="caution">
            <span>This proposal changed since you opened it.</span>
            <Button size="sm" onClick={() => location.reload()}>Load the latest</Button>
          </Notice>
        )}
        {status === "expired" && content.expiresOn && (
          <Notice tone="caution">This proposal expired on {formatDay(content.expiresOn)}. You can still explore it. To go ahead, ask {studio.businessName} to extend it{studio.email && <> at <a className="underline underline-offset-2" href={`mailto:${studio.email}`}>{studio.email}</a></>}.</Notice>
        )}
        {status === "declined" && <Notice tone="neutral">This proposal was declined. {studio.businessName} can publish a new version if you would like to continue.</Notice>}

        <div className="pt-10 pb-12 @2xl:pt-20 @2xl:pb-16">
          <p className="text-lg text-ink-2">Prepared for {[content.client.name, content.client.company].filter(Boolean).join(", ") || "your client"}</p>
          <h1 className="display mt-3 max-w-[16ch] text-[2.75rem] break-words @2xl:text-[4.25rem]">{content.title || "Untitled proposal"}</h1>
          {content.intro && <p className="mt-6 max-w-[56ch] text-[1.1875rem] leading-[1.55] whitespace-pre-line text-ink-2 @2xl:text-[1.3125rem]">{content.intro}</p>}
        </div>

        <div className="grid items-start gap-x-16 @4xl:grid-cols-[minmax(0,1fr)_20.5rem]">
          <main className="min-w-0 space-y-16 pb-20">
            {content.description && (
              <section aria-labelledby="about">
                <h2 id="about" className="mb-2 text-xl font-semibold">About the project</h2>
                <p className="max-w-[66ch] text-lg whitespace-pre-line text-ink-2">{content.description}</p>
              </section>
            )}
            {content.deliverables.length > 0 ? (
              <>
                <BudgetSection c={c} readOnly={!open} onAsk={open ? askAboutBudget : null} />
                <section aria-labelledby="scope">
                  <h2 id="scope" className="display text-[2rem] @2xl:text-[2.5rem]">Shape your project</h2>
                  <p className="mt-3 mb-10 max-w-[58ch] text-lg text-ink-2">
                    Items marked with a lock are part of every version. Choose from the rest, and the price and delivery date follow.
                  </p>
                  <ScopeSection c={c} readOnly={!open} />
                </section>
              </>
            ) : (
              <p className="rounded-lg border border-dashed border-line-strong p-8 text-center text-ink-3">Deliverables will appear here.</p>
            )}

            {c.quote.payments.length > 0 && (
              <section aria-labelledby="payments">
                <h2 id="payments" className="text-xl font-semibold">Payments</h2>
                <p className="mt-1 text-ink-2">
                  Work starts {formatDay(c.quote.schedule.startOn)} and takes about {plural(c.quote.schedule.workingDays, "working day")}. Dates assume Monday to Friday and include time for reviews.
                </p>
                <PaymentTable
                  currency={content.currency}
                  payments={c.quote.payments.map((p) => ({ title: p.milestone.title, description: p.milestone.description, shareBp: p.milestone.shareBp, amountMinor: p.amountMinor, dueOn: p.dueOn }))}
                />
              </section>
            )}
            {content.paymentTerms && <section aria-labelledby="terms"><h2 id="terms" className="mb-1 text-xl font-semibold">Terms</h2><Prose>{content.paymentTerms}</Prose></section>}
            {content.notes && <section aria-labelledby="notes"><h2 id="notes" className="mb-1 text-xl font-semibold">Good to know</h2><Prose>{content.notes}</Prose></section>}
            <footer className="border-t border-line pt-6 text-sm text-ink-2">
              <p className="font-medium text-ink">{studio.ownerName}</p>
              <p>{[studio.ownerRole, studio.businessName, studio.location].filter(Boolean).join(", ")}</p>
              {studio.email && <a className="text-accent underline-offset-2 hover:underline" href={`mailto:${studio.email}`}>{studio.email}</a>}
            </footer>
          </main>

          <aside aria-label="Your configuration" className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-lg border border-line-strong bg-surface p-5 @4xl:block">
            <Summary c={c} actions={actions} printHref={printHref} />
          </aside>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 border-t border-line-strong bg-surface/95 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm @4xl:hidden">
        <ScopeBar c={c} />
        <div className="mt-2.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xl leading-tight font-semibold tracking-[-0.02em]" data-testid="total-mobile"><AnimatedMoney minor={c.quote.price.totalMinor} currency={content.currency} /></p>
            {c.budgetMinor !== null ? <BudgetLine c={c} /> : <p className="truncate text-sm text-ink-2">Delivery {formatDayShort(c.quote.schedule.deliverOn)}</p>}
          </div>
          <Button variant="accent" size="lg" onClick={() => setReviewing(true)}>Review <ChevronUp /></Button>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        Total {formatMoney(c.quote.price.totalMinor, content.currency)}, estimated delivery {formatDay(c.quote.schedule.deliverOn)}.
      </p>

      <Dialog open={reviewing} onOpenChange={setReviewing} title="Your project" style={accent}>
        <Summary c={c} actions={actions} printHref={printHref} />
      </Dialog>
      <CompareDialog c={c} open={comparing} onOpenChange={setComparing} readOnly={!open} style={accent} />
      {decision && (
        <DecisionDialog c={c} kind={decision.kind} token={token} initialMessage={decision.message} onClose={() => setDecision(null)} onStale={() => location.reload()} style={accent} />
      )}
    </div>
  );
}

function Notice({ tone, children }: { tone: "caution" | "neutral"; children: ReactNode }) {
  return (
    <div role="status" className={`flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 ${tone === "caution" ? "bg-caution/9 text-caution" : "bg-sunken text-ink-2"}`}>
      {children}
    </div>
  );
}
