import { MAX_MINOR, type Currency } from "./schema";

const DIGITS: Record<Currency, number> = { PHP: 2, USD: 2, EUR: 2, GBP: 2, AUD: 2, SGD: 2, JPY: 0 };
export const currencyDigits = (currency: Currency) => DIGITS[currency];

const SYMBOLS: Record<Currency, string> = { PHP: "₱", USD: "$", EUR: "€", GBP: "£", AUD: "A$", SGD: "S$", JPY: "¥" };
export const currencySymbol = (currency: Currency) => SYMBOLS[currency];

/** Shows decimals only when there are any: ₱185,000 and ₱185,000.50. */
export function formatMoney(minor: number, currency: Currency): string {
  const digits = DIGITS[currency];
  const abs = Math.abs(minor);
  const unit = 10 ** digits;
  const whole = Math.floor(abs / unit).toLocaleString("en-US");
  const rest = abs % unit;
  const decimals = rest === 0 ? "" : `.${String(rest).padStart(digits, "0")}`;
  return `${minor < 0 ? "−" : ""}${SYMBOLS[currency]}${whole}${decimals}`;
}

/** ₱1.24M, for tight spaces only. Never used where a client commits to a price. */
export function formatMoneyCompact(minor: number, currency: Currency): string {
  const major = minor / 10 ** DIGITS[currency];
  if (major < 100_000) return formatMoney(minor, currency);
  return SYMBOLS[currency] + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(major);
}

/** Plain digits for an input: 185000 or 185000.50. */
export function toInputValue(minor: number, currency: Currency): string {
  const digits = DIGITS[currency];
  const unit = 10 ** digits;
  const rest = minor % unit;
  const whole = Math.floor(minor / unit).toLocaleString("en-US");
  return rest === 0 ? whole : `${whole}.${String(rest).padStart(digits, "0")}`;
}

/** Reads typed money without going through a float. Returns null when it is not an amount. */
export function parseMoney(input: string, currency: Currency): number | null {
  const cleaned = input.replace(/[\s, ]/g, "").replace(/^(₱|A\$|S\$|\$|€|£|¥)/, "");
  const digits = DIGITS[currency];
  const match = /^(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > digits) return null;
  const minor = Number(match[1]! + fraction.padEnd(digits, "0"));
  return minor <= MAX_MINOR ? minor : null;
}

/** Moves an amount to a currency with a different number of decimals, keeping its face value. */
export function rescale(minor: number, from: Currency, to: Currency): number {
  const shift = DIGITS[to] - DIGITS[from];
  return shift >= 0 ? Math.min(MAX_MINOR, minor * 10 ** shift) : Math.round(minor / 10 ** -shift);
}
