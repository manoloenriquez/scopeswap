"use client";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect } from "react";
import { formatMoney } from "@/domain/money";
import type { Currency } from "@/domain/schema";

/** Counts to a new amount. Screen readers only ever get the final figure. */
export function AnimatedMoney(props: { minor: number; currency: Currency }) {
  return <Counter key={props.currency} {...props} />;
}

function Counter({ minor, currency }: { minor: number; currency: Currency }) {
  const value = useMotionValue(minor);
  // Whole units while moving, so decimals do not flicker.
  const text = useTransform(value, (v) => formatMoney(Number.isInteger(v) ? v : Math.round(v / 100) * 100, currency));
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) {
      value.set(minor);
      return;
    }
    const controls = animate(value, minor, { duration: 0.45, ease: [0.22, 1, 0.36, 1] });
    return () => controls.stop();
  }, [minor, reduced, value]);

  return (
    <>
      <span className="sr-only">{formatMoney(minor, currency)}</span>
      <motion.span aria-hidden="true">{text}</motion.span>
    </>
  );
}
