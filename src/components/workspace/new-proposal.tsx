"use client";
import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { createProposalAction } from "@/app/actions/workspace";
import { CURRENCIES, type Currency } from "@/domain/schema";
import { attempt } from "@/lib/attempt";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

export function NewProposal({ defaultCurrency }: { defaultCurrency: Currency }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="primary" onClick={() => { setError(null); setOpen(true); }}><Plus /> New proposal</Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="New proposal"
        description="You can change all of this later."
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="new-proposal" pending={pending}>{pending ? "Creating…" : "Create proposal"}</Button></>}
      >
        <form
          id="new-proposal"
          method="post"
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setError(null);
            start(async () => {
              const result = await attempt(() => createProposalAction({ title: String(form.get("title")), client: String(form.get("client")), currency: form.get("currency") as Currency }));
              if (result && !result.ok) setError(result.message);
            });
          }}
        >
          <Field label="Project title">{(p) => <input {...p} name="title" className="field" placeholder="Bakery website and online orders" maxLength={200} autoFocus />}</Field>
          <Field label="Client">{(p) => <input {...p} name="client" className="field" placeholder="Name or company" maxLength={160} />}</Field>
          <Field label="Currency">
            {(p) => <select {...p} name="currency" className="field" defaultValue={defaultCurrency}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>}
          </Field>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </form>
      </Dialog>
    </>
  );
}
