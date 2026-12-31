"use client";

/** The app's first screen: results, what's going on now and what needs a look. Everything else is a tap away. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, CircleAlert, Megaphone, Plus } from "lucide-react";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, fullTime, ghost, Metric, Notice, Page, pct, primary, rupees, Seg, Title, type Results } from "@/components/marketing/shared";
import { costText, NotConnected, people, StatusPill, type Cost, type Status } from "./shared";

type Totals = { sent: number; read: number; replied: number; failed: number; optedOut: number; cost: Cost };
type Sent = { id: string; name: string; status: Status; scheduledAt: string | null; at: string; total: number; left: number; sent: number; read: number; replied: number };
type Alert = { id: string; bad: boolean; text: string; href?: string };
type Data = {
  days: number; connected: boolean; started: boolean; now: Totals; before: Totals; results: Results; alerts: Alert[]; consent: { in: number; out: number };
  best: { id: string; name: string; href: string; results: Results }[]; latest: Sent[];
  live: { broadcasts: Sent[]; series: { id: string; name: string; people: number }[] };
};
type Health = { alerts: Alert[]; partial: boolean };
type Days = "7" | "30" | "90";

const num = (n: number) => n.toLocaleString("en-IN");
const brought = (r: Results) => [r.revenue ? `${rupees(r.revenue)} in payments` : "", r.won ? `${num(r.won)} won` : "", r.leads ? `${num(r.leads)} new lead${r.leads === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");

export function WaOverview() {
  const router = useRouter();
  const [days, setDays] = useState<Days>("30");
  const [data, setData] = useState<Data | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback((alive: () => boolean) => { void api<Data>(`/api/wa/overview?days=${days}`).then((r) => { if (!alive()) return; if (r.ok) setData(r.data); else setMsg({ ok: false, text: r.data.error ?? "Couldn't load the numbers" }); }); }, [days]);
  useEffect(() => {
    let on = true;
    load(() => on);
    const t = setInterval(() => load(() => on), 60_000);
    return () => { on = false; clearInterval(t); };
  }, [load]);
  useEffect(() => { void api<{ health: Health | null }>("/api/wa/overview/health").then((r) => r.ok && setHealth(r.data.health)); }, []);
  async function create() {
    const r = await api<{ broadcast: { id: string } }>("/api/wa/broadcasts", { method: "POST", body: "{}" });
    if (r.ok) router.push(`/whatsapp/broadcasts/${r.data.broadcast.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't start one" });
  }
  usePhoneAction({ label: "New broadcast", icon: Plus, onClick: () => void create() });
  const alerts = [...(health?.alerts ?? []), ...(data?.alerts ?? [])].sort((a, b) => Number(b.bad) - Number(a.bad));
  return (
    <Page wide>
      <Title title="Overview" eyebrow="WhatsApp marketing" actions={<button type="button" onClick={create} className={`max-md:hidden ${primary}`}><Plus className="w-4 h-4" /> New broadcast</button>} />
      {data && !data.connected && <NotConnected />}
      {!data ? <div className="phone-card h-40 animate-pulse" /> : (
        <>
          {(alerts.length > 0 || (data.connected && health?.partial)) && (
            <section className="space-y-2">
              <h2 className="text-lg font-bold">Needs a look</h2>
              <ul className="phone-card divide-y">
                {alerts.map((a) => <li key={a.id}><AlertRow a={a} /></li>)}
                {data.connected && health?.partial && <li className="px-4 py-3 text-sm text-muted-foreground">Couldn&apos;t check everything with Meta just now, such as the billing currency.</li>}
              </ul>
            </section>
          )}
          {!data.started ? (
            <Empty icon={Megaphone} title="Nothing sent yet" text="Send an approved template to a group of contacts, or set up messages that go by themselves. Results show here.">
              <div className="flex flex-wrap justify-center gap-2"><button type="button" onClick={create} className={primary}><Plus className="w-4 h-4" /> New broadcast</button><Link href="/whatsapp/sequences" className={ghost}>Automated messages</Link></div>
            </Empty>
          ) : (
            <>
              <ResultsNow d={data} days={days} setDays={setDays} />
              <Live d={data} />
              {data.best.length > 0 && (
                <List title="What worked best">
                  {data.best.map((b) => <Item key={b.id} href={b.href} name={b.name} sub={brought(b.results)} />)}
                </List>
              )}
              {data.latest.length > 0 && (
                <List title="Latest broadcasts" all="/whatsapp/broadcasts">
                  {data.latest.map((b) => <Item key={b.id} href={`/whatsapp/broadcasts/${b.id}`} name={b.name} sub={`${fullTime(b.at)} · ${num(b.sent)} sent, ${pct(b.read, b.sent)} read, ${pct(b.replied, b.sent)} replied`} />)}
                </List>
              )}
            </>
          )}
          <List title="Who you can message" all="/whatsapp/opt-ins">
            <Item href="/whatsapp/opt-ins" name={`${people(data.consent.in)} opted in`} sub={`${people(data.consent.out)} opted out, and never get broadcasts`} />
          </List>
        </>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function ResultsNow({ d, days, setDays }: { d: Data; days: Days; setDays: (v: Days) => void }) {
  const { now: t, before, results: r } = d, cost = costText(t.cost), money = r.leads != null || r.revenue != null;
  const quiet = !t.sent && !t.failed && !r.leads && !r.won && !r.revenue;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-3 text-lg font-bold">Results <Link href="/whatsapp/analytics" className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">Details</Link></h2>
        <div className="w-60"><Seg<Days> label="Period" value={days} onChange={setDays} items={[{ id: "7", label: "7 days" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }]} /></div>
      </div>
      {quiet ? <p className="phone-card px-4 py-5 text-sm text-muted-foreground">Nothing was sent in the last {d.days} days.</p> : (
        <>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
            <Metric label="Messages sent" value={num(t.sent)} sub={before.sent ? `${num(before.sent)} in the ${d.days} days before` : undefined} />
            <Metric label="Read" value={pct(t.read, t.sent)} sub={before.sent ? `${pct(before.read, before.sent)} before` : undefined} />
            <Metric label="Replied" value={pct(t.replied, t.sent)} sub={before.sent ? `${pct(before.replied, before.sent)} before` : undefined} />
            {r.leads != null && <Metric label="New leads" value={num(r.leads)} />}
            {r.won != null && <Metric label="Deals won" value={num(r.won)} sub={r.wonValue ? `worth ${rupees(r.wonValue)}` : undefined} />}
            {r.revenue != null && <Metric label="Payments" value={rupees(r.revenue)} sub={`${num(r.sales ?? 0)} invoice${r.sales === 1 ? "" : "s"}, incl. GST`} />}
          </div>
          <p className="text-xs text-muted-foreground">
            {[cost ? `Meta's charge: ${cost.value} (${cost.sub})` : "", t.failed ? `${num(t.failed)} not delivered` : "", t.optedOut ? `${num(t.optedOut)} opted out` : ""].filter(Boolean).map((x) => `${x}. `).join("")}
            {money && "Leads and sales count within 30 days of a reply, or 7 days of a read. A deal and a payment can be the same sale."}
          </p>
        </>
      )}
    </section>
  );
}

function Live({ d }: { d: Data }) {
  const { broadcasts, series } = d.live;
  if (!broadcasts.length && !series.length) return null;
  return (
    <List title="Happening now">
      {broadcasts.map((b) => <Item key={b.id} href={`/whatsapp/broadcasts/${b.id}`} name={b.name} pill={<StatusPill status={b.status} />} sub={b.status === "scheduled" && b.scheduledAt ? `Goes ${fullTime(b.scheduledAt)}` : `${num(b.total - b.left)} of ${people(b.total)}`} />)}
      {series.map((s) => <Item key={s.id} href={`/whatsapp/sequences/${s.id}`} name={s.name} sub={`Automated · ${people(s.people)} in progress`} />)}
    </List>
  );
}

function AlertRow({ a }: { a: Alert }) {
  const body = <><CircleAlert aria-hidden className={`mt-0.5 w-4 h-4 shrink-0 ${a.bad ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`} /><span className="min-w-0 flex-1 break-words text-sm">{a.text}</span></>;
  const cls = "flex items-start gap-3 px-4 py-3";
  return a.href ? <Link href={a.href} className={`${cls} hover:bg-muted/60`}>{body}<ChevronRight className="mt-0.5 w-4 h-4 shrink-0 text-muted-foreground" /></Link> : <div className={cls}>{body}</div>;
}
function List({ title, all, children }: { title: string; all?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2>{all && <Link href={all} aria-label={`See all: ${title}`} className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">See all</Link>}</div>
      <div className="phone-card divide-y">{children}</div>
    </section>
  );
}
function Item({ href, name, sub, pill }: { href: string; name: string; sub: string; pill?: React.ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
      <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate font-semibold">{name}</span>{pill}</span><span className="block text-sm text-muted-foreground">{sub}</span></span>
      <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
