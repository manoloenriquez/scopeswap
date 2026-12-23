/**
 * Two modules trading places: the filled pair has moved, the outlines show where each
 * could go. Together they read as an S.
 */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="3" width="13" height="8" rx="2" fill="currentColor" />
      <rect x="9" y="13" width="13" height="8" rx="2" fill="var(--accent)" />
      <rect x="17.75" y="3.75" width="3.5" height="6.5" rx="1.25" fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".35" />
      <rect x="2.75" y="13.75" width="3.5" height="6.5" rx="1.25" fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".35" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.03em]">
      <LogoMark />
      ScopeSwap
    </span>
  );
}
