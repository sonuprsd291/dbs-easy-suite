"use client";

/** The CRM's Ads tab: what a lead costs, then the campaigns that bring them. Ad changes are approved in the Marketing Hub. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Megaphone, RefreshCw, Settings } from "lucide-react";
import { Empty, Page, Seg, Title, api, fmtDay, ghost, primary } from "@/components/calendar/shared";
import { SelectField } from "@/components/ui/select-field";
import type { AdsOverview } from "@/lib/paid-rules";

type Data = { connected: false } | ({ connected: true; approveAt: string; clientId: string; clients: Named[] } & AdsOverview);
type Named = { id: string; name: string };
type Days = "7" | "30" | "90";
const DAYS: { id: Days; label: string }[] = [{ id: "7", label: "7 days" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }];

const count = (n: number | null) => (n === null ? "–" : Math.round(n).toLocaleString("en-IN"));
const span = (r: { start: string; end: string }) => `${fmtDay(r.start, { day: "numeric", month: "short" })} to ${fmtDay(r.end, { day: "numeric", month: "short" })}`;
const plural = (n: number, one: string) => `${count(n)} ${one}${Math.round(n) === 1 ? "" : "s"}`;

export function PaidHome() {
  const [days, setDays] = useState<Days>("30");
  const [client, setClient] = useState(""); // "" = the first one
  const [pick, setPick] = useState<{ clients: Named[]; clientId: string }>({ clients: [], clientId: "" });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => { setLoading(true); setTick((n) => n + 1); }, []);
  useEffect(() => {
    let old = false; // a slower answer for the period chosen before must not replace this one
    void api<Data>(`/api/paid/overview?${new URLSearchParams({ days, client })}`).then((r) => {
      if (old) return;
      setLoading(false);
      const { clients, clientId } = r.data as { clients?: Named[]; clientId?: string };
      if (clients) setPick({ clients, clientId: clientId ?? "" });
      if (r.ok) { setData(r.data); setError(null); } else setError(r.data.error ?? "Couldn't load your ads");
    });
    return () => { old = true; };
  }, [days, client, tick]);

  const on = data?.connected ? data : null;
  return (
    <Page>
      <Title title="Ads" eyebrow={on ? span(on.range) : undefined} actions={pick.clients.length > 0 && (
        <div className="flex items-center gap-2">
          {pick.clients.length > 1 && <SelectField aria-label="Client" className="h-11 w-40 rounded-2xl border border-border/70 bg-card px-4 text-[15px] font-semibold md:w-56" value={client || pick.clientId} onChange={(e) => { setLoading(true); setClient(e.target.value); }}>
            {pick.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>}
          <Link href="/crm/paid/settings" aria-label="Ads settings" title="Ads settings" className="m-press grid size-11 shrink-0 place-items-center rounded-2xl border border-border/70 bg-card text-muted-foreground hover:text-foreground"><Settings className="w-4 h-4" /></Link>
        </div>
      )} />
      {error ? (
        <Empty icon={Megaphone} title="Couldn't load your ads" text={error}><button type="button" onClick={reload} disabled={loading} className={ghost}><RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />Try again</button></Empty>
      ) : !data ? (
        <div className="space-y-4" aria-busy><div className="phone-card h-44 animate-pulse" /><div className="phone-card h-36 animate-pulse" /></div>
      ) : !data.connected ? (
        <Empty icon={Megaphone} title="See what your ads bring in" text="Connect the Marketing Hub to see Google and Meta spend beside your leads.">
          <Link href="/crm/paid/settings" className={primary}>Connect</Link>
        </Empty>
      ) : (
        <>
          <Seg label="Period" value={days} onChange={(d) => { if (d !== days) { setLoading(true); setDays(d); } }} items={DAYS} />
          <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            {data.platforms.length > 0 && <Hero d={data} />}
            {data.waiting.length > 0 && (
              <a href={data.approveAt} target="_blank" rel="noreferrer" className="m-press phone-card flex items-center gap-3 px-5 py-4 hover:bg-muted/40 md:px-6">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{plural(data.waiting.length, "ad change")} waiting for approval</span><span className="block truncate text-sm text-muted-foreground">{data.waiting[0].title}</span></span>
                <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400">Open in Hub<ArrowUpRight className="w-4 h-4" /></span>
              </a>
            )}
            <Campaigns key={data.clientId} d={data} />
          </div>
        </>
      )}
    </Page>
  );
}

const moneyIn = (currency: string) => (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(n));

function Hero({ d }: { d: AdsOverview }) {
  const money = moneyIn(d.currency), t = d.total;
  const change = t.spend !== null && t.prevSpend ? Math.round(((t.spend - t.prevSpend) / t.prevSpend) * 100) : null;
  return (
    <section className="phone-card p-5 md:p-7">
      <p className="text-[13px] font-semibold text-muted-foreground">Cost per lead</p>
      <p className="mt-1 font-heading text-[44px] font-extrabold leading-none tracking-tight tabular-nums md:text-[56px]">{money(t.costPerLead)}</p>
      <dl className="mt-6 grid grid-cols-3 gap-4">
        <Fact label="Spent" value={money(t.spend)} note={change === null ? t.gap : change === 0 ? "Same as before" : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than before`} />
        <Fact label={t.crm ? "Leads in CRM" : "Leads"} value={count(t.crm ? t.crm.leads : t.adLeads)} note={t.crmGap} />
        {t.crm && <Fact label="Won" value={count(t.crm.won)} note={t.crm.wonValue ? money(t.crm.wonValue) : undefined} />}
      </dl>
    </section>
  );
}
function Fact({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return <div className="min-w-0"><dt className="truncate text-[13px] text-muted-foreground">{label}</dt><dd className="mt-0.5 text-lg font-bold tabular-nums md:text-xl">{value}</dd>{note && <dd className="text-xs text-muted-foreground">{note}</dd>}</div>;
}

/** "₹1,000 · 5 leads": the spend, or why it isn't known, and the CRM's leads, else the ad platform's own. On a phone it breaks after the dot. */
function Spent({ p, money }: { p: AdsOverview["platforms"][number]; money: (n: number | null) => string }) {
  const leads = p.crm ? p.crm.leads : p.leads;
  return <p className="text-[13px] text-muted-foreground">{p.gap ?? money(p.spend)}{leads !== null && <>{"\u00a0· "}<span className="whitespace-nowrap">{plural(leads, "lead")}</span></>}</p>;
}

const TOP = 5;
/** One line per campaign, highest spend first, under the dates its spend covers: one list, or one per platform when Google's and Meta's differ. */
function Campaigns({ d }: { d: AdsOverview }) {
  const [all, setAll] = useState(false);
  const money = moneyIn(d.currency), rows = all ? d.campaigns : d.campaigns.slice(0, TOP);
  if (!d.platforms.length) return d.accounts.google_ads || d.accounts.meta ? <Empty icon={Megaphone} title="No ad data in this period" />
    : <Empty icon={Megaphone} title="No ad account connected" text="Connect Google Ads or Meta Ads in the Marketing Hub to see spend beside your leads." />;
  return (
    <section className="phone-card overflow-hidden">
      <div className={`grid divide-x divide-border/60 ${d.platforms.length > 1 ? "grid-cols-2" : ""}`}>
        {d.platforms.map((p) => (
          <div key={p.platform} className="min-w-0 px-5 py-4 md:px-6">
            <p className="text-[13px] text-muted-foreground">{p.label}</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">{money(p.costPerLead)}<span className="text-[13px] font-normal text-muted-foreground"> per lead</span></p>
            <Spent p={p} money={money} />
          </div>
        ))}
      </div>
      {d.campaignLists.map((l) => {
        const own = rows.filter((c) => !l.platform || c.platform === l.platform);
        return own.length > 0 && (
          <div key={l.label} className="border-t border-border/60">
            <p className="px-5 pt-4 text-[13px] font-semibold md:px-6">{l.label} <span className="font-normal text-muted-foreground">{span(l.range)}{l.crmGap && ` · ${l.crmGap}`}</span></p>
            <ul className="px-5 pb-2 md:px-6">{own.map((c, k) => (
              <li key={`${c.platform}-${c.id}-${k}`} className="flex items-start justify-between gap-4 border-b border-border/50 py-3 last:border-0">
                <span className="min-w-0"><span className="line-clamp-2 break-words text-[15px] font-medium">{c.name}</span><span className="text-[13px] text-muted-foreground">{d.platforms.length > 1 ? `${c.platform === "meta" ? "Meta" : "Google"} · ` : ""}{money(c.spend)} · {plural(c.crm ? c.crm.leads : c.leads, "lead")}{c.crm ? (c.crm.won ? ` · ${count(c.crm.won)} won` : "") : ` counted by ${c.platform === "meta" ? "Meta" : "Google"}`}</span></span>
                <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums">{money(c.costPerLead)}</span><span className="block text-xs text-muted-foreground">per lead</span></span>
              </li>
            ))}</ul>
          </div>
        );
      })}
      {d.campaigns.length > TOP && <button type="button" onClick={() => setAll(!all)} className="h-12 w-full border-t border-border/60 text-sm font-semibold text-indigo-600 hover:bg-muted/40 dark:text-indigo-400">{all ? "Show fewer" : `Show all ${d.campaigns.length}`}</button>}
    </section>
  );
}
