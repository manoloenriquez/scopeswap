"use client";
import { ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { resetDemoAction, updateSettingsAction, type SettingsErrors } from "@/app/actions/workspace";
import { CURRENCIES, type Currency, type Settings } from "@/domain/schema";
import { attempt } from "@/lib/attempt";
import { accentStyle, contrast, readableAccent } from "@/lib/color";
import { StudioMark } from "../configurator/studio-mark";
import { Button, buttonClass } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";
import { NumberInput } from "../ui/money-input";
import { useToast } from "../ui/toast";

const ACCENTS = [
  ["#3F3DD9", "Indigo"], ["#0B63CE", "Blue"], ["#0A7568", "Teal"], ["#2F6B32", "Green"], ["#B0431E", "Rust"], ["#A32A5B", "Berry"], ["#17161B", "Ink"],
] as const;

function Section({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-12 gap-y-5 border-t border-line py-8 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div><h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm text-ink-2">{about}</p></div>
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function SettingsForm({ initial }: { initial: Settings }) {
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [pending, start] = useTransition();
  const toast = useToast();
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const hex = /^#[0-9a-fA-F]{6}$/.test(form.accentColor) ? form.accentColor : saved.accentColor;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const input = (key: "ownerName" | "ownerRole" | "email" | "businessName" | "location", label: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[key]}>
      {(p) => <input {...p} type={key === "email" ? "email" : "text"} className="field" value={form[key]} onChange={(e) => set(key, e.target.value)} />}
    </Field>
  );

  return (
    <form
      className="mt-8"
      method="post"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await attempt(() => updateSettingsAction(form));
          if (!result.ok) {
            setErrors("errors" in result && result.errors ? result.errors : {});
            toast(result.message, { tone: "error" });
            return;
          }
          setErrors({});
          setSaved(form);
          toast("Settings saved.");
        });
      }}
    >
      <Section title="Profile" about="Who clients will be talking to.">
        {input("ownerName", "Your name")}
        {input("ownerRole", "Role")}
        {input("email", "Email", "Shown on proposals so clients can reach you.")}
        {input("location", "Location")}
      </Section>

      <Section title="Brand" about="Used on client pages and PDFs from your next published version.">
        <div className="sm:col-span-2">{input("businessName", "Business name")}</div>
        <LogoField value={form.logoDataUrl} name={form.businessName} error={errors.logoDataUrl} onChange={(v) => set("logoDataUrl", v)} />
        <div className="sm:col-span-2">
          <Field label="Accent color" error={errors.accentColor} hint={contrast(hex, "#f8f6f1") < 4.5 ? "This color is light, so we darken it slightly to keep text readable." : "Used for selections and the accept button."}>
            {(p) => (
              <div className="flex flex-wrap items-center gap-2">
                <input type="color" aria-label="Pick a color" className="size-9 shrink-0 rounded-md border border-line-strong bg-surface p-1" value={hex} onChange={(e) => set("accentColor", e.target.value.toUpperCase())} />
                <input {...p} className="field w-28" value={form.accentColor} maxLength={7} onChange={(e) => set("accentColor", e.target.value)} />
                {ACCENTS.map(([color, name]) => (
                  <button key={color} type="button" aria-label={name} title={name} aria-pressed={form.accentColor.toUpperCase() === color} onClick={() => set("accentColor", color)} className="size-7 rounded-full border-2 border-surface shadow-[0_0_0_1px_var(--color-line-strong)] aria-pressed:shadow-[0_0_0_2px_var(--color-ink)]" style={{ background: color }} />
                ))}
              </div>
            )}
          </Field>
          <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-line bg-paper px-5 py-4" style={accentStyle(hex)} aria-label="Preview of your brand" role="img">
            <StudioMark studio={{ ...form, businessName: form.businessName || "Your studio" }} />
            <span className={buttonClass("accent")} style={{ background: readableAccent(hex) }}>Review and accept</span>
          </div>
        </div>
      </Section>

      <Section title="Proposal defaults" about="Applied to new proposals. Each one can be changed.">
        <Field label="Currency" error={errors.defaultCurrency}>
          {(p) => <select {...p} className="field" value={form.defaultCurrency} onChange={(e) => set("defaultCurrency", e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>}
        </Field>
        <Field label="Working capacity" hint="Hours your team can give one project each week." error={errors.capacityHoursPerWeek}>
          {(p) => <NumberInput {...p} value={form.capacityHoursPerWeek} min={1} max={400} suffix="hrs" onChange={(n) => set("capacityHoursPerWeek", n)} />}
        </Field>
        <Field label="Timezone" hint="Proposals expire at the end of the day here." error={errors.timezone}>
          {(p) => <TimezoneSelect {...p} value={form.timezone} onChange={(v) => set("timezone", v)} />}
        </Field>
        <Field label="Payment terms" className="sm:col-span-2" error={errors.defaultTerms}>
          {(p) => <textarea {...p} className="field min-h-32 resize-y" maxLength={4000} value={form.defaultTerms} onChange={(e) => set("defaultTerms", e.target.value)} />}
        </Field>
      </Section>

      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-2 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:px-0">
        {dirty && <span className="mr-auto text-sm text-ink-2">Unsaved changes</span>}
        <Button disabled={!dirty || pending} onClick={() => { setForm(saved); setErrors({}); }}>Discard</Button>
        <Button type="submit" variant="primary" pending={pending} disabled={!dirty}>{pending ? "Saving…" : "Save settings"}</Button>
      </div>
    </form>
  );
}

function TimezoneSelect({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void; id: string }) {
  // The browser's list can differ from the server's, so it is filled in after the page loads.
  const [zones, setZones] = useState([value]);
  return (
    <select {...rest} className="field" value={value} onPointerDown={() => setZones(allZones(value))} onFocus={() => setZones(allZones(value))} onChange={(e) => onChange(e.target.value)}>
      {(zones.includes(value) ? zones : [value, ...zones]).map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
    </select>
  );
}
const allZones = (current: string) => [...new Set([current, ...Intl.supportedValuesOf("timeZone")])].sort();

function LogoField({ value, name, error, onChange }: { value: string | null; name: string; error?: string; onChange: (v: string | null) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const message = problem ?? error;
  return (
    <div className="sm:col-span-2">
      <span className="mb-1.5 block text-sm font-medium">Logo</span>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-16 min-w-40 items-center justify-center rounded-md border border-dashed border-line-strong bg-surface px-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL */}
          {value ? <img src={value} alt={`${name} logo`} className="max-h-10 max-w-40 object-contain" /> : <span className="text-sm text-ink-3">Name shown instead</span>}
        </div>
        <Button onClick={() => file.current?.click()}><ImagePlus /> {value ? "Replace" : "Upload logo"}</Button>
        {value && <Button variant="ghost" onClick={() => onChange(null)}><Trash2 /> Remove</Button>}
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-label="Logo file"
          onChange={async (e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            if (!picked) return;
            try {
              onChange(await shrink(picked));
              setProblem(null);
            } catch (err) {
              setProblem((err as Error).message);
            }
          }}
        />
      </div>
      <p role={message ? "alert" : undefined} className={`mt-1.5 text-xs ${message ? "text-danger" : "text-ink-3"}`}>{message ?? "PNG, JPEG or WebP. Transparent PNG works best."}</p>
    </div>
  );
}

/** Redraws the image at display size, which also drops metadata and anything that is not pixels. */
async function shrink(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPEG or WebP image.");
  if (file.size > 10_000_000) throw new Error("That image is over 10 MB. Choose a smaller one.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file couldn't be read as an image."); });
  const scale = Math.min(1, 640 / bitmap.width, 240 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/png");
  if (url.length > 690_000) throw new Error("That logo is too detailed to store. Try a simpler version.");
  return url;
}

export function DemoPanel() {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <section className="mt-10 rounded-lg border border-line-strong p-5 sm:flex sm:items-center sm:justify-between sm:gap-8">
      <div>
        <h2 className="font-semibold">Sample proposals</h2>
        <p className="mt-1 max-w-[56ch] text-sm text-ink-2">
          Seven proposals for a fictional studio, one in every status. <a href="/demo" target="_blank" className="font-medium text-accent underline-offset-2 hover:underline">Open the sample client link</a>, or put them back to how they started.
        </p>
      </div>
      <Button className="mt-4 sm:mt-0" pending={pending} onClick={() => setAsking(true)}><RotateCcw /> {pending ? "Resetting…" : "Reset samples"}</Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Reset the sample proposals?"
        description="Changes to the seven samples are discarded, and they get new client links. Proposals you created and your settings are not touched."
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => {
              setAsking(false);
              start(async () => {
                const result = await attempt(resetDemoAction);
                toast(result.ok ? "Samples are back to how they started." : result.message, { tone: result.ok ? "neutral" : "error" });
              });
            }}>Reset samples</Button>
          </>
        }
      />
    </section>
  );
}
