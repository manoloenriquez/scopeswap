"use client";
import { useState, type InputHTMLAttributes } from "react";
import { currencySymbol, parseMoney, toInputValue } from "@/domain/money";
import type { Currency } from "@/domain/schema";
import { cn } from "@/lib/cn";

/** Edits an integer amount as text. Keeps what you typed until it is valid, then tidies it on blur. */
export function MoneyInput({
  value,
  currency,
  onChange,
  quiet,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number; currency: Currency; onChange: (minor: number) => void; quiet?: boolean }) {
  const [typing, setTyping] = useState<string | null>(null);
  const invalid = typing !== null && typing !== "" && parseMoney(typing, currency) === null;
  return (
    <span className={cn("relative block", className)}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-sm text-ink-3", quiet && "sm:hidden")}>
        {currencySymbol(currency)}
      </span>
      <input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        className={cn(quiet ? "field-quiet" : "field", "text-right", currencySymbol(currency).length > 1 && "pl-9!")}
        aria-invalid={invalid || undefined}
        value={typing ?? toInputValue(value, currency)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTyping(e.target.value);
          const minor = e.target.value.trim() === "" ? 0 : parseMoney(e.target.value, currency);
          if (minor !== null) onChange(minor);
        }}
        onBlur={() => setTyping(null)}
      />
    </span>
  );
}

/** The same behavior for plain numbers with a fixed step. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  quiet,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "max" | "step"> & {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  quiet?: boolean;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const read = (text: string) => {
    const n = /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : NaN;
    // Compare in steps with a tolerance, since 33.33 / 0.01 is not exactly 3333.
    const steps = n / step;
    return n >= min && n <= max && Math.abs(steps - Math.round(steps)) < 1e-6 ? n : null;
  };
  return (
    <span className={cn("relative block", className)}>
      <input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        className={cn(quiet ? "field-quiet" : "field", "text-right", suffix && (suffix.length > 1 ? "pr-9!" : "pr-6.5!"))}
        aria-invalid={(typing !== null && read(typing) === null) || undefined}
        value={typing ?? String(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTyping(e.target.value);
          const n = read(e.target.value);
          if (n !== null) onChange(n);
        }}
        onBlur={() => setTyping(null)}
      />
      {suffix && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-sm text-ink-3">
          {suffix}
        </span>
      )}
    </span>
  );
}
