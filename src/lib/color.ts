import type { CSSProperties } from "react";

const PAPER = "#f8f6f1";
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Darkens a brand color just enough to read as text on paper and to carry white text. */
export function readableAccent(hex: string): string {
  let color = hex.toLowerCase();
  for (let i = 0; i < 40 && contrast(color, PAPER) < 4.5; i++) {
    color = `#${channels(color).map((c) => Math.round(c * 0.94).toString(16).padStart(2, "0")).join("")}`;
  }
  return color;
}

export const accentStyle = (hex: string) => ({ "--accent": readableAccent(hex) }) as CSSProperties;
