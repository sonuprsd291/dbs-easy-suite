"use client";

/** What the marketing apps' screens share: statuses, result cards and small formats. */
export { api, Shell } from "@/components/invoices/shared";
export { Empty, Field, ghost, input, Notice, Page, primary, Seg, Title, Toggle, Initials } from "@/components/hr/shared";

/** What followed: null = an app that is off, or that this person may not open */
export type Results = { leads: number | null; won: number | null; wonValue: number | null; sales: number | null; revenue: number | null };
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const IST = { timeZone: "Asia/Kolkata" } as const;
export const fullTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
export const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "–");

export const pill = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold";
export const CAMPAIGN_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  scheduled: { label: "Scheduled", cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  sending: { label: "Sending", cls: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  paused: { label: "Paused", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  sent: { label: "Sent", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
};

/** A small number with a label, for campaign and sequence results */
export function Metric({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="phone-card px-4 py-3">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Leads, won deals and money that followed a campaign or sequence */
export function ResultCards({ results: r, how = "a click or reply, or 7 days of an open", what = "emails" }: { results: Results; how?: string; what?: string }) {
  if (r.leads == null && r.revenue == null) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">What it led to</h2>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
        {r.leads != null && <Metric label="New leads" value={r.leads.toLocaleString("en-IN")} />}
        {r.won != null && <Metric label="Deals won" value={r.won.toLocaleString("en-IN")} sub={r.wonValue ? `worth ${rupees(r.wonValue)}` : undefined} />}
        {r.revenue != null && <Metric label="Payments" value={rupees(r.revenue)} sub={`${r.sales ?? 0} invoice${r.sales === 1 ? "" : "s"} paid, incl. GST`} />}
      </div>
      <p className="text-xs text-muted-foreground">Counted when it happens within 30 days of {how}. If someone acted on several {what}, the last one gets the credit. Deals and payments can be the same sale, so don&apos;t add them together.</p>
    </section>
  );
}
