"use client";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { formatMoney, rescale } from "@/domain/money";
import { quote } from "@/domain/quote";
import { CURRENCIES, type Currency, type Discount, type Milestone, type ProposalContent } from "@/domain/schema";
import { canonical, cheapestCompletion, lockedIds, suggestedSelection } from "@/domain/selection";
import { formatDay, plural } from "@/lib/dates";
import { Button, IconButton } from "../ui/button";
import { Field } from "../ui/field";
import { MoneyInput, NumberInput } from "../ui/money-input";
import { EditorSection, IssueNotes, newId, nudge, patch, type EditorProps } from "./shared";

export function BasicsEditor({ content, update, today }: EditorProps) {
  const [email, setEmail] = useState(content.client.email);
  const emailValid = email === "" || z.email().safeParse(email).success;
  const setClient = (change: Partial<ProposalContent["client"]>) => update((c) => ({ ...c, client: { ...c.client, ...change } }));
  const currency = (to: Currency) =>
    update((c) => ({
      ...c,
      currency: to,
      deliverables: c.deliverables.map((d) => ({ ...d, priceMinor: rescale(d.priceMinor, c.currency, to) })),
      discounts: c.discounts.map((d) => (d.type === "fixed" ? { ...d, amountMinor: rescale(d.amountMinor, c.currency, to) } : d)),
    }));
  return (
    <>
      <EditorSection title="Project">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Project title" className="sm:col-span-3">
            {(p) => <input {...p} className="field h-11 text-lg font-medium" value={content.title} maxLength={200} onChange={(e) => update((c) => ({ ...c, title: e.target.value }))} />}
          </Field>
          <Field label="Cover introduction" className="sm:col-span-3" hint="The first thing your client reads. Two or three sentences about what this makes possible.">
            {(p) => <textarea {...p} className="field min-h-24 resize-y" maxLength={4000} value={content.intro} onChange={(e) => update((c) => ({ ...c, intro: e.target.value }))} />}
          </Field>
          <Field label="Project description" className="sm:col-span-3">
            {(p) => <textarea {...p} className="field min-h-36 resize-y" placeholder="The situation today, and how you will approach it" maxLength={8000} value={content.description} onChange={(e) => update((c) => ({ ...c, description: e.target.value }))} />}
          </Field>
          <Field label="Currency" hint="Changing this keeps the numbers and doesn't convert them.">
            {(p) => <select {...p} className="field" value={content.currency} onChange={(e) => currency(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>}
          </Field>
          <Field label="Valid until" hint="Can't be accepted after this day." error={content.expiresOn && content.expiresOn < today ? "This date has passed." : null}>
            {(p) => <input {...p} type="date" className="field" value={content.expiresOn ?? ""} onChange={(e) => update((c) => ({ ...c, expiresOn: e.target.value || null }))} />}
          </Field>
          <Field label="Planned start" hint={content.startOn ? "Moves later if accepted after this date." : "Empty means it starts on acceptance."}>
            {(p) => <input {...p} type="date" className="field" value={content.startOn ?? ""} onChange={(e) => update((c) => ({ ...c, startOn: e.target.value || null }))} />}
          </Field>
        </div>
      </EditorSection>
      <EditorSection title="Client">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Contact name">{(p) => <input {...p} className="field" maxLength={120} value={content.client.name} onChange={(e) => setClient({ name: e.target.value })} />}</Field>
          <Field label="Company">{(p) => <input {...p} className="field" maxLength={160} value={content.client.company} onChange={(e) => setClient({ company: e.target.value })} />}</Field>
          <Field label="Email" hint="For your records. Not shown on the proposal." error={emailValid ? null : "Enter a complete email address to save it."}>
            {(p) => (
              <input {...p} type="email" className="field" maxLength={200} value={email} onChange={(e) => {
                const v = e.target.value.trim();
                setEmail(v);
                if (v === "" || z.email().safeParse(v).success) setClient({ email: v });
              }} />
            )}
          </Field>
        </div>
      </EditorSection>
    </>
  );
}

export function PricingEditor({ content, update, issues, today }: EditorProps) {
  const setDiscount = (id: string, change: (d: Discount) => Discount) => update((c) => ({ ...c, discounts: c.discounts.map((d) => (d.id === id ? change(d) : d)) }));
  const smallest = cheapestCompletion(content, lockedIds(content));
  const scenarios = [
    { name: "Smallest version", ids: smallest ? canonical(content, smallest) : null },
    { name: "Your suggestion", ids: suggestedSelection(content).ids },
  ];
  return (
    <>
      <EditorSection title="What this adds up to" about="Discounts and schedule included.">
        <table className="w-full max-w-xl text-left">
          <thead><tr className="border-b border-line-strong text-sm text-ink-2"><th className="py-2 font-normal">Configuration</th><th className="py-2 text-right font-normal">Total</th><th className="py-2 text-right font-normal">Working time</th></tr></thead>
          <tbody>
            {scenarios.map(({ name, ids }) => {
              const q = ids && quote(content, ids, today);
              return (
                <tr key={name} className="border-b border-line">
                  <th scope="row" className="py-2.5 font-medium">{name}</th>
                  <td className="py-2.5 text-right">{q ? formatMoney(q.price.totalMinor, content.currency) : "Not possible yet"}</td>
                  <td className="py-2.5 text-right">{q ? plural(q.schedule.workingDays, "day") : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </EditorSection>
      <EditorSection title="Schedule" about="Delivery is total effort plus buffer, spread over five working days a week. Public holidays are not counted.">
        <div className="grid max-w-xl gap-5 sm:grid-cols-2">
          <Field label="Weekly capacity" hint="Hours you can give this project each week.">
            {(p) => <NumberInput {...p} value={content.capacityHoursPerWeek} min={1} max={400} suffix="hrs" onChange={(n) => update((c) => ({ ...c, capacityHoursPerWeek: n }))} />}
          </Field>
          <Field label="Review buffer" hint="Added to effort for feedback and revisions.">
            {(p) => <NumberInput {...p} value={content.bufferPercent} min={0} max={100} suffix="%" onChange={(n) => update((c) => ({ ...c, bufferPercent: n }))} />}
          </Field>
        </div>
      </EditorSection>
      <EditorSection
        title="Discounts"
        about="Applied from top to bottom, each to what is left after the one above. The total never goes below zero."
        action={<Button size="sm" disabled={content.discounts.length >= 6} onClick={() => update((c) => ({ ...c, discounts: [...c.discounts, { id: newId(), label: "", type: "percent", percentBp: 500 }] }))}><Plus /> Add discount</Button>}
      >
        {content.discounts.length === 0 ? <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-3">No discounts.</p> : (
          <ul className="space-y-2.5">
            {content.discounts.map((d, i) => (
              <li key={d.id}>
                <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_auto]">
                  <input aria-label="Discount name" placeholder="Returning client" className="field max-sm:col-span-2" maxLength={120} value={d.label} onChange={(e) => setDiscount(d.id, (x) => ({ ...x, label: e.target.value }))} />
                  <select aria-label={`Type of ${d.label || "discount"}`} className="field" value={d.type} onChange={(e) => setDiscount(d.id, (x) => (e.target.value === "fixed" ? { id: x.id, label: x.label, type: "fixed", amountMinor: 0 } : { id: x.id, label: x.label, type: "percent", percentBp: 500 }))}>
                    <option value="percent">Percentage</option>
                    <option value="fixed">Fixed amount</option>
                  </select>
                  {d.type === "percent" ? (
                    <NumberInput aria-label={`Percentage for ${d.label || "discount"}`} value={d.percentBp / 100} min={0} max={100} step={0.01} suffix="%" onChange={(n) => setDiscount(d.id, () => ({ ...d, percentBp: Math.round(n * 100) }))} />
                  ) : (
                    <MoneyInput aria-label={`Amount for ${d.label || "discount"}`} value={d.amountMinor} currency={content.currency} onChange={(amountMinor) => setDiscount(d.id, () => ({ ...d, amountMinor }))} />
                  )}
                  <div className="flex max-sm:col-span-2 max-sm:justify-end">
                    <IconButton label="Apply earlier" disabled={i === 0} onClick={() => update((c) => ({ ...c, discounts: nudge(c.discounts, d.id, -1) }))}><ArrowUp /></IconButton>
                    <IconButton label="Apply later" disabled={i === content.discounts.length - 1} onClick={() => update((c) => ({ ...c, discounts: nudge(c.discounts, d.id, 1) }))}><ArrowDown /></IconButton>
                    <IconButton label={`Remove ${d.label || "discount"}`} onClick={() => update((c) => ({ ...c, discounts: c.discounts.filter((x) => x.id !== d.id) }))}><Trash2 /></IconButton>
                  </div>
                </div>
                <IssueNotes issues={issues} targetId={d.id} />
              </li>
            ))}
          </ul>
        )}
      </EditorSection>
    </>
  );
}

export function PaymentsEditor({ content, update, issues, today }: EditorProps) {
  const total = content.milestones.reduce((s, m) => s + m.shareBp, 0);
  const set = (id: string, change: Partial<Milestone>) => update((c) => ({ ...c, milestones: patch(c.milestones, id, change) }));
  const example = quote(content, suggestedSelection(content).ids, today);
  const evenly = () =>
    update((c) => {
      const base = Math.floor(10_000 / c.milestones.length);
      return { ...c, milestones: c.milestones.map((m, i) => ({ ...m, shareBp: i === 0 ? 10_000 - base * (c.milestones.length - 1) : base })) };
    });
  return (
    <>
      <EditorSection
        title="Payment milestones"
        about="Shares follow the total your client chooses. They are shown in schedule order."
        action={<Button size="sm" disabled={content.milestones.length >= 12} onClick={() => update((c) => ({ ...c, milestones: [...c.milestones, { id: newId(), title: "", description: "", shareBp: Math.max(0, 10_000 - total), progressBp: 5000 }] }))}><Plus /> Add milestone</Button>}
      >
        <ul className="border-t border-line">
          {content.milestones.map((m) => {
            const payment = example.payments.find((p) => p.milestone.id === m.id);
            return (
              <li key={m.id} className="border-b border-line py-3.5">
                <div className="grid grid-cols-[1fr_1fr_2rem] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_11rem_2rem]">
                  <input aria-label="Milestone name" placeholder="Milestone name" className="field font-medium max-sm:col-span-2" maxLength={160} value={m.title} onChange={(e) => set(m.id, { title: e.target.value })} />
                  <IconButton label={`Remove ${m.title || "milestone"}`} className="mt-0.5 sm:col-start-4 sm:row-start-1" onClick={() => update((c) => ({ ...c, milestones: c.milestones.filter((x) => x.id !== m.id) }))}><Trash2 /></IconButton>
                  <NumberInput aria-label={`Share for ${m.title || "milestone"}`} value={m.shareBp / 100} min={0} max={100} step={0.01} suffix="%" onChange={(n) => set(m.id, { shareBp: Math.round(n * 100) })} />
                  <select aria-label={`When ${m.title || "milestone"} is due`} className="field max-sm:col-span-2" value={m.progressBp} onChange={(e) => set(m.id, { progressBp: Number(e.target.value) })}>
                    {[...new Set([...Array.from({ length: 21 }, (_, i) => i * 500), m.progressBp])].sort((a, b) => a - b).map((bp) => (
                      <option key={bp} value={bp}>{bp === 0 ? "At kickoff" : bp === 10_000 ? "On delivery" : `${bp / 100}% through`}</option>
                    ))}
                  </select>
                  <input aria-label={`Description of ${m.title || "milestone"}`} placeholder="What has to happen" className="field-quiet col-span-full -ml-0 text-sm text-ink-2" maxLength={400} value={m.description} onChange={(e) => set(m.id, { description: e.target.value })} />
                </div>
                {payment && <p className="mt-1 pl-2 text-sm text-ink-3">{formatMoney(payment.amountMinor, content.currency)} around {formatDay(payment.dueOn)}, for your suggested scope</p>}
                <IssueNotes issues={issues} targetId={m.id} />
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex min-h-8 items-center justify-between gap-3 text-sm">
          <p role="status" className={total === 10_000 ? "text-positive" : "font-medium text-danger"}>
            {total === 10_000 ? "Shares total 100%." : total < 10_000 ? `${(10_000 - total) / 100}% still to assign.` : `${(total - 10_000) / 100}% too much.`}
          </p>
          {total !== 10_000 && content.milestones.length > 0 && <Button size="sm" onClick={evenly}>Split evenly</Button>}
        </div>
      </EditorSection>
    </>
  );
}

export function TermsEditor({ content, update }: EditorProps) {
  const area = (key: "paymentTerms" | "notes" | "internalNotes", label: string, hint: string, placeholder: string) => (
    <Field label={label} hint={hint}>
      {(p) => <textarea {...p} className="field min-h-32 resize-y" maxLength={4000} placeholder={placeholder} value={content[key]} onChange={(e) => update((c) => ({ ...c, [key]: e.target.value }))} />}
    </Field>
  );
  return (
    <>
      <EditorSection title="Shown to your client">
        <div className="space-y-5">
          {area("paymentTerms", "Payment terms", "Your client agrees to these when accepting.", "When invoices are due, how to pay, and what happens to extra work")}
          {area("notes", "Notes", "Anything they should know or prepare.", "What you need from your client, and when")}
        </div>
      </EditorSection>
      <EditorSection title="Only for you">
        {area("internalNotes", "Private notes", "Never sent to your client's browser.", "Budget hints, risks, reminders")}
      </EditorSection>
    </>
  );
}
