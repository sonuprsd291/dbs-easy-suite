"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts a figure up when it first appears or changes: "₹1,06,790", "354", "17h", "50%".
 * Only the number inside the text moves; the prefix/suffix and Indian digit grouping stay.
 * Skipped for people who prefer reduced motion.
 */
export function AnimatedValue({ value, duration = 700 }: { value: string; duration?: number }) {
  const m = value.match(/^([^]*?)(-?[\d,]+(?:\.\d+)?)([^]*)$/);
  const target = m ? Number(m[2].replace(/,/g, "")) : NaN;
  const decimals = m && m[2].includes(".") ? m[2].split(".")[1].length : 0;
  const grouped = !!m && m[2].includes(",");
  const [shown, setShown] = useState<number>(Number.isFinite(target) ? target : 0);
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (!Number.isFinite(target)) return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = from.current ?? 0;
    from.current = target;
    if (reduce || start === target) { setShown(target); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration), e = 1 - Math.pow(1 - k, 3);
      setShown(start + (target - start) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  if (!m || !Number.isFinite(target)) return <>{value}</>;
  const n = grouped
    ? shown.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : shown.toFixed(decimals);
  return <span className="tabular-nums">{m[1]}{n}{m[3]}</span>;
}
