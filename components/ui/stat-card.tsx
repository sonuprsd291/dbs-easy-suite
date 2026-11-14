"use client";

import Link from "next/link";
import { AnimatedValue } from "@/components/ui/animated-value";

export type Tone = "blue" | "violet" | "red" | "amber" | "green" | "slate";

/** Summary tile: coloured icon chip, label, a counting-up figure and an optional line under it. */
export function StatCard({ icon: Icon, tone = "blue", label, value, sub, href, valueClass = "" }: {
  icon?: React.ElementType; tone?: Tone; label: string; value: string; sub?: React.ReactNode; href?: string; valueClass?: string;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        {Icon && <span className={`tile-icon tone-${tone}`}><Icon className="w-[18px] h-[18px]" /></span>}
        <p className="text-[13px] font-medium text-muted-foreground leading-tight">{label}</p>
      </div>
      <p className={`text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums mt-3 leading-none ${valueClass}`}><AnimatedValue value={value} /></p>
      {sub && <div className="text-xs text-muted-foreground mt-1.5">{sub}</div>}
    </>
  );
  const cls = "block rounded-2xl border bg-card p-4 sm:p-5 min-w-0";
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Friendly empty state: icon in a soft blue tile, a line of text, optional action. */
export function EmptyState({ icon: Icon, title, text, children }: { icon: React.ElementType; title?: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="py-8 px-4 text-center">
      <span className="empty-icon"><Icon className="w-6 h-6" /></span>
      {title && <p className="font-semibold">{title}</p>}
      <p className="text-sm text-muted-foreground max-w-sm mx-auto mt-1">{text}</p>
      {children && <div className="mt-4 flex justify-center">{children}</div>}
    </div>
  );
}
