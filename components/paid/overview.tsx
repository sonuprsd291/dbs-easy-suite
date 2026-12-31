"use client";

/** Ads: three numbers, the change waiting for a yes, and one line per platform. Everything else is behind a tap. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, Megaphone, RefreshCw } from "lucide-react";
import { Empty, Notice, Page, Seg, Title, api, fmtDay, ghost, primary, useConfirm } from "@/components/calendar/shared";
import { SelectField } from "@/components/ui/select-field";
import type { AdsOverview, HubChange } from "@/lib/paid-rules";

type Data = { connected: false; admin: boolean } | ({ connected: true; admin: boolean; canDecide: boolean; clientId: string; clients: Named[] } & AdsOverview);
type Named = { id: string; name: string };
type Days = "7" | "30" | "90";
const DAYS: { id: Days; label: string }[] = [{ id: "7", label: "7 days" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }];

const count = (n: number) => Math.round(n).toLocaleString("en-IN");
const span = (r: { start: string; end: string }) => `${fmtDay(r.start, { day: "numeric", month: "short" })} to ${fmtDay(r.end, { day: "numeric", month: "short" })}`;
const plural = (n: number, one: string) => `${count(n)} ${one}${Math.round(n) === 1 ? "" : "s"}`;
const placeOf = (p: string) => (p === "meta" ? "Meta Ads" : p === "google_ads" ? "Google Ads" : p === "merchant" ? "Google Shopping" : "Ads");
const DONE: Record<string, string> = { live: "Applied", rejected: "Rejected", failed: "Didn't go through", rolled_back: "Undone" };

export function PaidHome() {
  const [days, setDays] = useState<Days>("30");
  const [client, setClient] = useState(""); // "" = the first one
  const [pick, setPick] = useState<{ clients: Named[]; clientId: string }>({ clients: [], clientId: "" });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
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
      <Title title="Ads" eyebrow={on ? span(on.range) : undefined} actions={pick.clients.length > 1 && (
        <SelectField aria-label="Client" className="h-11 w-40 rounded-2xl border border-border/70 bg-card px-4 text-[15px] font-semibold md:w-56" value={client || pick.clientId} onChange={(e) => { setLoading(true); setClient(e.target.value); }}>
          {pick.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
      )} />
      {error ? (
        <Empty icon={Megaphone} title="Couldn't load your ads" text={error}><button type="button" onClick={reload} disabled={loading} className={ghost}><RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />Try again</button></Empty>
      ) : !data ? (
        <div className="space-y-4" aria-busy><div className="phone-card h-44 animate-pulse" /><div className="phone-card h-36 animate-pulse" /></div>
      ) : !data.connected ? (
        <Empty icon={Megaphone} title="See what your ads bring in" text={data.admin ? "Connect the Marketing Hub to see Google and Meta spend beside your leads." : "Ask your admin to connect the Marketing Hub."}>
          {data.admin && <Link href="/paid/settings" className={primary}>Connect</Link>}
        </Empty>
      ) : (
        <>
          <Seg label="Period" value={days} onChange={(d) => { if (d !== days) { setLoading(true); setDays(d); } }} items={DAYS} />
          <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            <Hero d={data} />
            {data.waiting.length > 0 && <Waiting key={`${data.clientId}:${data.waiting[0].id}`} client={{ id: data.clientId, name: data.clients.length > 1 ? data.client : "" }} list={data.waiting} canDecide={data.canDecide} onDone={(m) => { setMsg(m); reload(); }} />}
            <Platforms d={data} />
            {data.recent.length > 0 && <Fold title="Recent changes" className="phone-card"><ul>{data.recent.map((c) => (
              <li key={c.id} className="border-t border-border/60 px-5 py-3 text-sm"><p className="font-medium">{c.title}</p><p className="text-muted-foreground">{DONE[c.status] ?? c.status} · {placeOf(c.platform)}</p></li>
            ))}</ul></Fold>}
          </div>
        </>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

const moneyIn = (currency: string) => (n: number | null) => (n === null ? "–" : new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(n));

function Hero({ d }: { d: AdsOverview }) {
  const money = moneyIn(d.currency), t = d.total;
  const change = t.prevSpend ? Math.round(((t.spend - t.prevSpend) / t.prevSpend) * 100) : null;
  return (
    <section className="phone-card p-5 md:p-7">
      <p className="text-[13px] font-semibold text-muted-foreground">Cost per lead</p>
      <p className="mt-1 font-heading text-[44px] font-extrabold leading-none tracking-tight tabular-nums md:text-[56px]">{money(t.costPerLead)}</p>
      <dl className="mt-6 grid grid-cols-3 gap-4">
        <Fact label="Spent" value={money(t.spend)} note={change === null ? undefined : change === 0 ? "Same as before" : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than before`} />
        <Fact label={t.crm ? "Leads in CRM" : "Leads"} value={count(t.crm ? t.crm.leads : t.adLeads)} />
        {t.crm && <Fact label="Won" value={count(t.crm.won)} note={t.crm.wonValue ? money(t.crm.wonValue) : undefined} />}
      </dl>
    </section>
  );
}
function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="min-w-0"><dt className="truncate text-[13px] text-muted-foreground">{label}</dt><dd className="mt-0.5 text-lg font-bold tabular-nums md:text-xl">{value}</dd>{note && <dd className="text-xs text-muted-foreground">{note}</dd>}</div>;
}

/** One change at a time, with what it does and why. Nothing changes in the ad account before Approve is confirmed. */
function Waiting({ client, list, canDecide, onDone }: { client: Named; list: HubChange[]; canDecide: boolean; onDone: (m: { ok: boolean; text: string }) => void }) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const { confirm, dialog } = useConfirm();
  const c = list[i];
  async function decide(decision: "approve" | "reject") {
    if (decision === "approve" && !(await confirm({ title: "Make this change now?", body: `${c.title}. This goes live in ${client.name ? `${client.name}'s ` : ""}${placeOf(c.platform)} straight away.`, action: "Approve", cancel: "Not now" }))) return;
    setBusy(decision);
    const r = await api<{ status: string; error: string | null }>(`/api/paid/changes/${c.id}`, { method: "POST", body: JSON.stringify({ decision, client: client.id }) });
    setBusy(null);
    onDone(!r.ok ? { ok: false, text: r.data.error ?? "Couldn't save your answer" }
      : r.data.status === "failed" ? { ok: false, text: `Not applied. ${r.data.error ?? "The ad account refused the change"}` }
      : { ok: true, text: r.data.status === "live" ? "Done. The change is live" : "Rejected. Nothing changed" });
  }
  return (
    <section className="phone-card p-5 md:p-6">
      <div className="flex items-center justify-between gap-3 text-[13px] font-semibold">
        <span className="text-indigo-600 dark:text-indigo-400">Waiting for your approval</span>
        {list.length > 1 && <button type="button" disabled={!!busy} onClick={() => setI((i + 1) % list.length)} className="-my-2 h-10 px-1 text-muted-foreground hover:text-foreground">{i + 1} of {list.length} · Next</button>}
      </div>
      <p className="mt-2 text-lg font-bold leading-snug">{c.title}</p>
      <p className="mt-0.5 text-sm text-muted-foreground">{placeOf(c.platform)}</p>
      {c.error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">Last try didn&apos;t go through: {c.error}</p>}
      {c.reason && <Fold title="Why" className="-mx-5 mt-2 md:-mx-6"><p className="whitespace-pre-line px-5 pb-3 text-sm text-muted-foreground md:px-6">{c.reason}</p></Fold>}
      {canDecide ? (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={!!busy} onClick={() => decide("approve")} className={`${primary} flex-1 md:flex-none`}>{busy === "approve" ? "Applying…" : "Approve"}</button>
          <button type="button" disabled={!!busy} onClick={() => decide("reject")} className={`${ghost} flex-1 md:flex-none`}>{busy === "reject" ? "Rejecting…" : "Reject"}</button>
        </div>
      ) : <p className="mt-3 text-sm text-muted-foreground">An admin or your agency approves this.</p>}
      {dialog}
    </section>
  );
}

function Platforms({ d }: { d: AdsOverview }) {
  const money = moneyIn(d.currency);
  if (!d.platforms.length) return <Empty icon={Megaphone} title="No ads in this period" />;
  return (
    <section className="phone-card overflow-hidden">
      {d.platforms.map((p, n) => {
        const campaigns = d.campaigns.filter((c) => c.platform === p.platform), sameDates = p.campaignRange.start === d.range.start && p.campaignRange.end === d.range.end;
        return (
          <Fold key={p.platform} className={n ? "border-t border-border/60" : ""} title={
            <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <span className="min-w-0"><span className="block font-semibold">{p.label}</span><span className="block truncate text-sm font-normal text-muted-foreground">{money(p.spend)} spent · {plural(p.crm ? p.crm.leads : p.leads, "lead")}</span></span>
              <span className="shrink-0 text-right"><span className="block font-bold tabular-nums">{money(p.costPerLead)}</span><span className="block text-xs font-normal text-muted-foreground">per lead</span></span>
            </span>}>
            <div className="border-t border-border/60 bg-muted/30 px-5 py-4 text-sm">
              {p.crm && <p className="text-muted-foreground">{placeOf(p.platform)} counted {plural(p.leads, "lead")}. {plural(p.crm.leads, "lead")} reached the CRM{p.crm.won ? `, and ${count(p.crm.won)} won at ${money(p.costPerSale)} each` : ""}.</p>}
              {campaigns.length > 0 && <p className="mt-3 text-[13px] font-semibold">Campaigns{sameDates ? "" : `, ${span(p.campaignRange)}`}{p.crm && campaigns.every((c) => !c.crm) ? `. Leads counted by ${placeOf(p.platform)}` : ""}</p>}
              <ul>{campaigns.map((c, k) => (
                <li key={`${c.id}-${k}`} className="flex items-start justify-between gap-4 py-2.5">
                  <span className="min-w-0"><span className="line-clamp-2 break-words font-medium">{c.name}</span><span className="text-muted-foreground">{money(c.spend)} · {plural(c.crm ? c.crm.leads : c.leads, "lead")}{c.crm?.won ? ` · ${count(c.crm.won)} won` : ""}</span></span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(c.costPerLead)}</span>
                </li>
              ))}</ul>
              {!campaigns.length && <p className="mt-1 text-muted-foreground">No campaigns ran {span(p.campaignRange)}.</p>}
            </div>
          </Fold>
        );
      })}
    </section>
  );
}

function Fold({ title, children, className = "" }: { title: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-3 px-5 py-3 text-left text-[15px] font-semibold md:px-6">
        {typeof title === "string" ? <span className="flex-1">{title}</span> : title}
        <ChevronDown className={`w-5 h-5 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && children}
    </div>
  );
}
