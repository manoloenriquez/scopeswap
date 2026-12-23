import type { Studio } from "@/domain/schema";

/** The studio's uploaded logo, or its name set as a wordmark. */
export function StudioMark({ studio }: { studio: Studio }) {
  if (studio.logoDataUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- an inline data URL gains nothing from the image optimizer
    return <img src={studio.logoDataUrl} alt={studio.businessName} className="h-9 w-auto max-w-48 object-contain object-left" />;
  }
  return <span className="text-lg font-semibold tracking-[-0.025em]">{studio.businessName}</span>;
}
