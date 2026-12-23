"use client";
import { useState, useTransition, type CSSProperties } from "react";
import { acceptAction, declineAction, sendConfigurationAction, type ActionResult } from "@/app/actions/client";
import { formatMoney } from "@/domain/money";
import { attempt } from "@/lib/attempt";
import { formatDay } from "@/lib/dates";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";
import { useToast } from "../ui/toast";
import type { Configuration } from "./use-configuration";

export type Decision = "accept" | "decline" | "send";

/** `token` is null in previews: everything can be tried, nothing is sent. */
export function DecisionDialog({
  c,
  kind,
  token,
  initialMessage,
  onClose,
  onStale,
  style,
}: {
  c: Configuration;
  kind: Decision;
  token: string | null;
  initialMessage: string;
  onClose: () => void;
  onStale: () => void;
  style: CSSProperties;
}) {
  const { content, quote, proposal } = c;
  const { studio } = proposal;
  const toast = useToast();
  const [name, setName] = useState(content.client.name);
  const [message, setMessage] = useState(kind === "send" ? initialMessage : "");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<{ text: string; stale: boolean } | null>(null);
  const [pending, start] = useTransition();
  const money = (n: number) => formatMoney(n, content.currency);

  const submit = () => {
    setError(null);
    if (name.trim().length < 2) return setError({ text: "Enter your full name.", stale: false });
    if (kind === "accept" && !confirmed) return setError({ text: "Tick the box to confirm.", stale: false });
    if (!token) return;
    const base = { token, versionId: proposal.versionId, clientName: name };
    start(async () => {
      const result = await attempt<ActionResult>(() =>
        kind === "accept"
          ? acceptAction({ ...base, ids: c.selection.ids, quotedOn: proposal.today, confirmed: true })
          : kind === "decline"
            ? declineAction({ ...base, reason: message })
            : sendConfigurationAction({ ...base, ids: c.selection.ids, quotedOn: proposal.today, message }),
      );
      if (!result.ok) return setError({ text: result.message, stale: "stale" in result && Boolean(result.stale) });
      onClose();
      if (kind === "send") toast(`Sent to ${studio.businessName}. They can see this exact configuration.`);
      else window.scrollTo({ top: 0 });
    });
  };

  const copy = {
    accept: { title: "Accept this configuration", submit: "Accept proposal", description: `Version ${proposal.versionNumber || "preview"} of ${content.title}` },
    decline: { title: "Decline this proposal", submit: "Decline proposal", description: `${studio.businessName} will be told. They can still send you a new version.` },
    send: { title: `Send to ${studio.businessName}`, submit: "Send configuration", description: "Share this configuration to discuss it. This does not accept the proposal." },
  }[kind];

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={copy.title}
      description={copy.description}
      style={style}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant={kind === "decline" ? "danger" : "accent"} type="submit" form="decision" pending={pending} disabled={!token}>
            {pending ? "Sending…" : token ? copy.submit : "Preview only"}
          </Button>
        </>
      }
    >
      {kind !== "decline" && (
        <dl className="mb-5 divide-y divide-line rounded-lg border border-line text-sm [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:px-3.5 [&>div]:py-2.5">
          <div className="items-baseline"><dt className="text-ink-2">Total</dt><dd className="text-lg font-semibold tracking-[-0.02em]">{money(quote.price.totalMinor)}</dd></div>
          <div><dt className="text-ink-2">Included</dt><dd>{c.selection.ids.length} of {content.deliverables.length} items</dd></div>
          <div><dt className="text-ink-2">Estimated delivery</dt><dd>{formatDay(quote.schedule.deliverOn)}</dd></div>
          {kind === "accept" && quote.payments[0] && (
            <div><dt className="text-ink-2">First payment, {quote.payments[0].milestone.title}</dt><dd>{money(quote.payments[0].amountMinor)}</dd></div>
          )}
        </dl>
      )}
      <form id="decision" method="post" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Your full name">
          {(p) => <input {...p} className="field" value={name} autoComplete="name" maxLength={120} onChange={(e) => setName(e.target.value)} />}
        </Field>
        {kind !== "accept" && (
          <Field label={kind === "send" ? "Message" : "Reason"} hint={kind === "send" ? "What would you like to change or discuss? Optional." : "Optional, but it helps the studio."}>
            {(p) => <textarea {...p} className="field min-h-24 resize-y" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />}
          </Field>
        )}
        {kind === "accept" && (
          <>
            <label className="flex gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4.5 shrink-0 accent-(--accent)" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>
                I accept this configuration, its price and its payment terms{content.client.company ? ` on behalf of ${content.client.company}` : ""}.
              </span>
            </label>
            <p className="text-xs text-ink-3">
              This records your name, the time and exactly what you chose. It is a confirmation inside ScopeSwap, not a certified electronic signature.
            </p>
          </>
        )}
        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-danger/8 px-3.5 py-2.5 text-sm text-danger">
            <span className="min-w-0 flex-1 basis-60">{error.text}</span>
            {error.stale && <Button size="sm" onClick={onStale}>Reload</Button>}
          </div>
        )}
      </form>
    </Dialog>
  );
}
