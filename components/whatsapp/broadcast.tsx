"use client";

/** One broadcast: write it and pick who gets it, then watch it go and see what came of it. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Copy, Download, Loader2, MessageCircle, Pause, Play, Reply, Send, Square, Trash2 } from "lucide-react";
import { downloadCsv } from "@/components/accounts/shared";
import { ChartCard, Columns, Empty as NoChart, HBars, LineChart } from "@/components/dashboard/charts";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { WaTemplateFields, tplReady, type WaTpl } from "@/components/leads/wa-template-fields";
import { api, Field, fullTime, ghost, input, Metric, Notice, Page, pct, primary, ResultCards, Title, type Results } from "@/components/marketing/shared";
import type { BroadcastReport } from "@/lib/wa-broadcast-report";
import { costText, people, phone, reach, StatusPill, type Stats, type Status } from "./shared";

type Audience = { everyone: boolean; segmentIds: string[]; excludeIds: string[]; optedInOnly: boolean; follow: { id: string; group: string; button?: string } | null };
type Broadcast = { id: string; app: string | null; name: string; status: Status; template: WaTpl; audience: Audience; note: string | null; scheduledAt: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string };
type Recipient = { id: string; leadId: string | null; name: string | null; phone: string; status: string; error: string | null; sentAt: string | null; readAt: string | null; repliedAt: string | null; button: string | null; optedOutAt: string | null };
type Data = { broadcast: Broadcast; stats: Stats; results: Results; report: BroadcastReport | null; recipients: Recipient[]; followName: string | null; chats: boolean; quietUntil: string | null };
type Reach = { count: number; sample: string[]; skipped: { noPhone: number; optedOut: number; notOptedIn: number; tooMany: number } };
type Seg = { id: string; name: string; people: number };

const GROUP: Record<string, string> = { not_read: "didn't read", read: "read but didn't reply to", replied: "replied to", failed: "didn't get" };
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`; };
const leftOut = (s: Reach["skipped"]) => [
  s.optedOut && `${s.optedOut.toLocaleString("en-IN")} opted out`, s.notOptedIn && `${s.notOptedIn.toLocaleString("en-IN")} haven't opted in`,
  s.tooMany && `${s.tooMany.toLocaleString("en-IN")} had enough broadcasts this week`, s.noPhone && `${s.noPhone.toLocaleString("en-IN")} with a number WhatsApp can't use`,
].filter(Boolean).join(", ");

export function WaBroadcastPage({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [gone, setGone] = useState(false);
  const [show, setShow] = useState("all");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    void api<Data>(`/api/wa/broadcasts/${id}?show=${show}`).then((r) => { if (r.ok) setData(r.data); else if (r.data.error === "Not found") setGone(true); });
  }, [id, show]);
  useEffect(load, [load]);
  const status = data?.broadcast.status;
  useEffect(() => {
    if (!status || status === "draft") return;
    const t = setInterval(load, status === "sending" ? 4_000 : 20_000);
    return () => clearInterval(t);
  }, [status, load]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    const r = await api<{ queued?: number }>(`/api/wa/broadcasts/${id}/send`, { method: "POST", body: JSON.stringify({ action, ...extra }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return false; }
    const said: Record<string, string> = { test: "Test sent", send: `Sending to ${people(r.data.queued ?? 0)}`, schedule: "Scheduled", unschedule: "Back to a draft", pause: "Paused", resume: "Sending again", stop: "Stopped" };
    setMsg({ ok: true, text: said[action] ?? "Done" });
    load();
    return true;
  };
  const make = async (body: Record<string, unknown>) => {
    const r = await api<{ broadcast: { id: string } }>("/api/wa/broadcasts", { method: "POST", body: JSON.stringify(body) });
    if (r.ok) router.push(`/whatsapp/broadcasts/${r.data.broadcast.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't make it" });
  };
  const remove = async () => {
    if (!window.confirm("Delete this broadcast and its results? Messages already sent stay in the chats.")) return;
    const r = await api(`/api/wa/broadcasts/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/whatsapp/broadcasts"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  };

  if (gone) return <Page><Title title="Broadcast" back={{ href: "/whatsapp/broadcasts", label: "Broadcasts" }} /><p className="text-sm text-muted-foreground">This broadcast was deleted.</p></Page>;
  if (!data) return <Page><div className="phone-card h-64 animate-pulse" /></Page>;
  const p = { data, act, make, remove, setMsg };
  return <>{status === "draft" || status === "scheduled" ? <Editor key={id} {...p} /> : <Sent {...p} show={show} setShow={setShow} />}<Notice msg={msg} onClose={() => setMsg(null)} /></>;
}

type Common = {
  data: Data; act: (action: string, extra?: Record<string, unknown>) => Promise<boolean>; make: (body: Record<string, unknown>) => Promise<void>;
  remove: () => Promise<void>; setMsg: (m: { ok: boolean; text: string }) => void;
};

function Editor({ data, act, remove, setMsg }: Common) {
  const [b, setB] = useState(data.broadcast);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [segs, setSegs] = useState<Seg[] | null>(null);
  const [reached, setReached] = useState<Reach | null>(null);
  const [sheet, setSheet] = useState<"" | "test" | "schedule" | "send">("");
  const [to, setTo] = useState("");
  const [at, setAt] = useState("");
  const { status, scheduledAt } = data.broadcast;
  useEffect(() => { void api<{ segments: Seg[] }>("/api/wa/segments").then((r) => r.ok && setSegs(r.data.segments)); }, []);
  const a = b.audience, key = JSON.stringify(a), some = a.everyone || a.segmentIds.length > 0 || !!a.follow;
  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => { void api<Reach>("/api/wa/audience", { method: "POST", body: key }).then((r) => { if (r.ok && !stale) setReached(r.data); }); }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [key]);

  const set = (p: Partial<Broadcast>) => { setB((x) => ({ ...x, ...p })); setDirty(true); };
  const setA = (p: Partial<Audience>) => set({ audience: { ...a, ...p } });
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  async function save(quiet = false) {
    setBusy("save");
    const r = await api(`/api/wa/broadcasts/${b.id}`, { method: "PATCH", body: JSON.stringify({ name: b.name, template: b.template, audience: b.audience }) });
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return false; }
    setDirty(false);
    if (!quiet) setMsg({ ok: true, text: "Saved" });
    return true;
  }
  async function go(action: string, extra: Record<string, unknown> = {}) {
    if (dirty && !(await save(true))) return;
    setBusy(action);
    if (await act(action, extra)) setSheet("");
    setBusy("");
  }
  const count = some ? reached?.count ?? 0 : 0, ready = tplReady(b.template) && count > 0;
  const out = some && reached ? leftOut(reached.skipped) : "";
  return (
    <Page wide>
      <Title title={b.name || "Broadcast"} eyebrow={<span className="inline-flex items-center gap-2">Broadcast <StatusPill status={status} label={status === "scheduled" && scheduledAt ? `Goes ${fullTime(scheduledAt)}` : undefined} /></span>} back={{ href: "/whatsapp/broadcasts", label: "Broadcasts" }}
        actions={<button type="button" onClick={() => save()} disabled={!dirty || busy === "save"} className={ghost}>{busy === "save" && <Loader2 className="w-4 h-4 animate-spin" />}{dirty ? "Save" : "Saved"}</button>} />
      {data.broadcast.note && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{data.broadcast.note}</p>}
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-5">
          <Field label="Name (only you see it)"><input value={b.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} className={input} /></Field>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">Message</h2>
            <p className="text-sm text-muted-foreground">Broadcasts use a template WhatsApp has approved. <Link href="/whatsapp/templates" className="font-semibold text-indigo-600">See all templates</Link></p>
            <div className="phone-card p-4"><WaTemplateFields field={input} value={b.template} onChange={(template) => set({ template })} quick="broadcast" /></div>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">Who gets it</h2>
            {a.follow ? (
              <div className="phone-card flex flex-wrap items-center gap-3 p-4 text-sm">
                <span className="min-w-0 flex-1">People who {a.follow.group === "button" ? <>tapped “{a.follow.button}” in</> : GROUP[a.follow.group]} <b>{data.followName}</b></span>
                <button type="button" onClick={() => setA({ follow: null })} className="font-semibold text-indigo-600">Pick segments instead</button>
              </div>
            ) : (
              <ul className="phone-card divide-y">
                <li><Check on={a.everyone} onChange={(everyone) => setA({ everyone })} label="Everyone with a phone number" /></li>
                {!a.everyone && segs?.map((s) => <li key={s.id}><Check on={a.segmentIds.includes(s.id)} onChange={(on) => setA({ segmentIds: toggle(a.segmentIds, s.id, on) })} label={s.name} n={s.people} /></li>)}
              </ul>
            )}
            {!a.follow && <p className="text-sm text-muted-foreground">Segments update themselves, and are counted again when the broadcast goes. <Link href="/whatsapp/segments/new" className="font-semibold text-indigo-600">New segment</Link></p>}
            {!!segs?.length && (
              <details className="phone-card" open={a.excludeIds.length > 0}>
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Leave someone out</summary>
                <ul className="divide-y border-t">{segs.map((s) => <li key={s.id}><Check on={a.excludeIds.includes(s.id)} onChange={(on) => setA({ excludeIds: toggle(a.excludeIds, s.id, on) })} label={s.name} n={s.people} /></li>)}</ul>
              </details>
            )}
            <div className="phone-card"><Check on={a.optedInOnly} onChange={(optedInOnly) => setA({ optedInOnly })} label="Only people with a recorded opt-in" hint="People who opted out are always left out" /></div>
          </section>
        </div>
        <aside className="space-y-3">
          <div className="phone-card p-4" aria-live="polite">
            <p className="text-[13px] font-semibold text-muted-foreground">Will get it</p>
            <p className="text-3xl font-extrabold tabular-nums">{!some ? "0" : reached ? reached.count.toLocaleString("en-IN") : "–"}</p>
            <p className="text-xs text-muted-foreground">{!some ? "Pick a segment, or everyone." : reached?.sample.length ? `${reached.sample.join(", ")}${count > reached.sample.length ? ` and ${(count - reached.sample.length).toLocaleString("en-IN")} more` : ""}` : reached ? "Nobody matches right now." : ""}</p>
            {out && <p className="mt-1 text-xs text-muted-foreground">Left out: {out}.</p>}
          </div>
          <button type="button" onClick={() => setSheet("send")} disabled={!ready} className={`${primary} w-full`}><Send className="w-4 h-4" /> Send now</button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSheet("schedule")} disabled={!tplReady(b.template) || !some} className={ghost}><Calendar className="w-4 h-4" /> Schedule</button>
            <button type="button" onClick={() => setSheet("test")} disabled={!tplReady(b.template)} className={ghost}>Send test</button>
          </div>
          {status === "scheduled" && <button type="button" onClick={() => go("unschedule")} className="w-full py-2 text-sm font-semibold text-amber-700 dark:text-amber-400">Cancel the schedule</button>}
          <button type="button" onClick={remove} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete draft</button>
        </aside>
      </div>
      {sheet === "test" && (
        <PhoneSheet title="Send a test" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <Field label="WhatsApp number" hint="Your own number. The message uses your name."><input type="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="98765 43210" className={input} autoFocus /></Field>
            <button type="button" onClick={() => go("test", { to })} disabled={!to || !!busy} className={`${primary} w-full`}>{busy === "test" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send test</button>
          </div>
        </PhoneSheet>
      )}
      {sheet === "schedule" && (
        <PhoneSheet title="Schedule" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <Field label="Send on"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={input} /></Field>
            <button type="button" onClick={() => go("schedule", { at: at ? new Date(at).toISOString() : "" })} disabled={!at || !!busy} className={`${primary} w-full`}>Schedule</button>
          </div>
        </PhoneSheet>
      )}
      {sheet === "send" && (
        <PhoneSheet title="Send this broadcast?" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <p className="text-sm"><b>{b.template.name}</b> goes to <b>{people(count)}</b>, about three a second. Meta charges for each marketing message. You can pause or stop it.</p>
            {data.quietUntil && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">It&apos;s quiet hours now, so sending starts at {clock(data.quietUntil)}.</p>}
            <button type="button" onClick={() => go("send")} disabled={!!busy} className={`${primary} w-full`}>{busy === "send" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send to {people(count)}</button>
          </div>
        </PhoneSheet>
      )}
    </Page>
  );
}

function Check({ on, onChange, label, n, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; n?: number; hint?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-4 py-2.5 text-sm">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1">{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
      {n != null && <span className="tabular-nums text-muted-foreground">{n.toLocaleString("en-IN")}</span>}
    </label>
  );
}

const num = (n: number) => n.toLocaleString("en-IN");
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const took = (m: number) => (m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : m < 48 * 60 ? `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? "" : "s"}` : `${Math.round(m / 1440)} days`);
const rate = (n: number, of: number) => (of ? (n / of) * 100 : 0);

function outcome(p: Recipient) {
  if (p.status === "queued") return "Waiting";
  if (p.status === "failed") return `Not sent${p.error ? `: ${p.error}` : ""}`;
  if (p.status === "skipped") return `Left out${p.error ? `: ${p.error.toLowerCase()}` : ""}`;
  return p.optedOutAt ? "Opted out" : p.button ? `Tapped “${p.button}”` : p.repliedAt ? "Replied" : p.status === "read" ? "Read" : p.status === "delivered" ? "Delivered" : "Sent";
}
const outcomeAt = (p: Recipient) => (p.status === "failed" || p.status === "skipped" ? null : p.optedOutAt ?? p.repliedAt ?? (p.status === "read" ? p.readAt : p.sentAt));

function Graphs({ s, report }: { s: Stats; report: BroadcastReport }) {
  const r = reach(s), { timeline, hours, others, missed } = report;
  const half = (n: number, m: number | null, one: string, many: string) => (!m ? "" : n === 1 ? `${one} after ${took(m)}` : `${many} within ${took(m)}`);
  const speed = [half(r.read, report.readMinutes, "Read", "Half of those who read it did so"), half(s.replied, report.replyMinutes, "replied", "half of the replies came")].filter(Boolean).join("; ");
  const busiest = Math.max(...hours), untimed = report.untimed ? `${people(report.untimed)} read it before the app kept read times, so they aren't in this graph.` : "";
  const versus = others && ([["Read", r.read, others.read], ["Replied", s.replied, others.replied], ["Opted out", s.optedOut, others.optedOut]] as const);
  return (
    <div className="viz-root space-y-4">
      <ChartCard title="Reads and replies after sending" subtitle={speed ? `${speed[0].toUpperCase()}${speed.slice(1)}.` : "People, by time since they were sent it"}
        table={timeline.length ? { head: ["Time since sending", "Read", "Replied"], rows: timeline.map((x) => [x.label, x.read, x.replied]) } : undefined}>
        {timeline.length ? <LineChart data={timeline} series={[{ key: "read", label: "Read", color: "var(--s1)" }, { key: "replied", label: "Replied", color: "var(--s2)" }]} /> : <NoChart>{untimed || "No reads or replies yet."}</NoChart>}
        {timeline.length > 0 && untimed && <p className="mt-2 text-xs text-muted-foreground">{untimed}</p>}
      </ChartCard>
      <div className="grid gap-4 md:grid-cols-2">
        <ChartCard title="How far it got" subtitle="Some people hide read receipts, so more may have read it">
          <HBars max={Math.max(1, s.total)} rows={([["On the list", s.total], ["Sent", r.sent], ["Delivered", r.delivered], ["Read", r.read], ["Replied", s.replied]] as const).map(([label, value]) => ({ label, value, display: label === "On the list" ? num(value) : `${num(value)} (${pct(value, label === "Sent" ? s.total : r.sent)})` }))} />
        </ChartCard>
        <ChartCard title="When people read it" subtitle={busiest ? `Busiest: ${hourName(hours.indexOf(busiest))} to ${hourName((hours.indexOf(busiest) + 1) % 24)}, India time` : "By hour of the day, India time"}
          table={busiest ? { head: ["Hour", "Read"], rows: hours.map((n, h) => [hourName(h), n]) } : undefined}>
          {busiest ? <Columns name="People who read it, by hour of the day" height={190} data={hours.map((value, h) => ({ label: hourName(h), value }))} /> : <NoChart>{untimed || "No reads yet."}</NoChart>}
        </ChartCard>
        {versus && (
          <ChartCard title="Against your other broadcasts" subtitle={`Share of messages sent. The others are ${num(others.broadcasts)} broadcast${others.broadcasts === 1 ? "" : "s"}, ${num(others.sent)} message${others.sent === 1 ? "" : "s"}`}>
            <HBars max={100} rows={versus.flatMap(([label, mine, theirs]) => [
              { label: `${label}: this one`, value: rate(mine, r.sent), display: pct(mine, r.sent) },
              { label: `${label}: the others`, value: rate(theirs, others.sent), display: pct(theirs, others.sent), color: "var(--muted-foreground)" },
            ])} />
          </ChartCard>
        )}
        {s.buttons.length > 0 && (
          <ChartCard title="Buttons tapped" subtitle="Share of messages sent">
            <HBars max={Math.max(1, r.sent)} rows={s.buttons.map((x) => ({ label: x.text, value: x.people, display: `${num(x.people)} (${pct(x.people, r.sent)})` }))} />
          </ChartCard>
        )}
        {missed.length > 0 && (
          <ChartCard title="Why some people didn't get it" subtitle={people(s.failed + s.skipped)}>
            <ul className="divide-y text-sm">{missed.map((f) => <li key={f.reason} className="flex items-start gap-3 py-2"><span className="min-w-0 flex-1 break-words">{f.reason}</span><span className="font-semibold tabular-nums">{num(f.n)}</span></li>)}</ul>
          </ChartCard>
        )}
      </div>
    </div>
  );
}

function Sent({ data, act, make, remove, setMsg, show, setShow }: Common & { show: string; setShow: (v: string) => void }) {
  const { broadcast: b, stats: s, results, report, recipients, chats, quietUntil } = data;
  const [sheet, setSheet] = useState(false);
  const cost = costText(s.cost);
  // Only when every charge is known, else it would look cheaper than it was
  const perLead = results.leads && s.cost.charged && !s.cost.unknown && report && !report.unreported ? s.cost.rupees / results.leads : null;
  async function download() {
    const r = await api<{ recipients: Recipient[] }>(`/api/wa/broadcasts/${b.id}?show=${show}&download=1`);
    if (!r.ok) return setMsg({ ok: false, text: r.data.error ?? "Couldn't download the list" });
    const at = (t: string | null) => (t ? fullTime(t) : "");
    downloadCsv(`${b.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "broadcast"}-people.csv`, [
      ["Name", "Phone", "Result", "Sent", "Read", "Replied", "Button", "Opted out"],
      ...r.data.recipients.map((p) => [p.name, p.phone, outcome(p), p.status === "failed" ? "" : at(p.sentAt), p.status === "read" ? at(p.readAt) || "Yes" : "", at(p.repliedAt), p.button, at(p.optedOutAt)]),
    ]);
  }
  const r = reach(s), notSent = s.failed + s.skipped, live = b.status === "sending" || b.status === "paused";
  const follow = (group: string, button?: string) => make({ name: `${b.name}: follow-up`.slice(0, 80), audience: { follow: { id: b.id, group, button } } });
  const groups = [
    { id: "not_read", label: "Didn't read it", n: r.sent - r.read }, { id: "read", label: "Read it but didn't reply" }, { id: "replied", label: "Replied", n: s.replied },
    ...s.buttons.map((x) => ({ id: "button", button: x.text, label: `Tapped “${x.text}”`, n: x.people })), { id: "failed", label: "Didn't get it", n: s.failed },
  ].filter((g) => !("n" in g) || g.n! > 0) as { id: string; button?: string; label: string; n?: number }[];
  return (
    <Page wide>
      <Title title={b.name} eyebrow={<span className="inline-flex items-center gap-2">Broadcast <StatusPill status={b.status} /></span>} back={{ href: "/whatsapp/broadcasts", label: "Broadcasts" }}
        actions={<>
          {b.app && b.status === "sending" && <button type="button" onClick={() => act("pause")} className={ghost}><Pause className="w-4 h-4" /> Pause</button>}
          {b.status === "paused" && <button type="button" onClick={() => act("resume")} className={primary}><Play className="w-4 h-4" /> Resume</button>}
          {live && <button type="button" onClick={() => window.confirm("Stop for good? People still waiting won't get it.") && act("stop")} className={ghost}><Square className="w-3.5 h-3.5 fill-current" /> Stop</button>}
          {!live && r.sent > 0 && <button type="button" onClick={() => setSheet(true)} className={primary}><Reply className="w-4 h-4" /> Follow up</button>}
          {!live && <button type="button" onClick={() => make({ copy: b.id })} className={ghost} title="Copy into a new draft"><Copy className="w-4 h-4" /><span className="max-sm:hidden">Copy</span></button>}
        </>} />
      <p className="text-sm text-muted-foreground">Template {b.template.name} · started {fullTime(b.startedAt ?? b.createdAt)}{b.finishedAt ? ` · ${b.status === "cancelled" ? "stopped" : "finished"} ${fullTime(b.finishedAt)}` : ""}</p>
      {b.status === "sending" && (
        <div className="space-y-1.5 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-300">
          <p>{quietUntil ? `Waiting for quiet hours to end at ${clock(quietUntil)}. ${people(s.queued)} still to go.` : `${(s.total - s.queued).toLocaleString("en-IN")} of ${people(s.total)} done.`}</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-sky-200/60 dark:bg-white/10"><div className="h-full bg-sky-600" style={{ width: `${s.total ? ((s.total - s.queued) / s.total) * 100 : 0}%` }} /></div>
        </div>
      )}
      {b.note && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{b.note}</p>}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
        <Metric label="Sent" value={r.sent.toLocaleString("en-IN")} sub={`of ${s.total.toLocaleString("en-IN")}${notSent ? `, ${notSent.toLocaleString("en-IN")} not sent` : ""}`} />
        <Metric label="Delivered" value={pct(r.delivered, r.sent)} sub={people(r.delivered)} />
        <Metric label="Read" value={pct(r.read, r.sent)} sub={people(r.read)} />
        <Metric label="Replied" value={pct(s.replied, r.sent)} sub={people(s.replied)} />
        <Metric label="Opted out" value={s.optedOut.toLocaleString("en-IN")} />
        {cost && <Metric label="Meta's charge" value={cost.value} sub={perLead ? `${cost.sub}. ₹${perLead.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for each new lead` : cost.sub} />}
      </div>
      {report && r.sent + s.failed + s.skipped > 0 && <Graphs s={s} report={report} />}
      <ResultCards results={results} how="a reply, or 7 days of reading it" what="broadcasts" />
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">People</h2>
        {recipients.length > 0 && <button type="button" onClick={download} className={`max-md:hidden ${ghost}`}><Download className="w-4 h-4" /> Download</button>}
      </div>
      <ChipRow label="Show" value={show} onChange={setShow} items={[{ id: "all", label: "Everyone" }, { id: "read", label: "Read" }, { id: "not_read", label: "Not read" }, { id: "replied", label: "Replied" }, { id: "opted_out", label: "Opted out" }, { id: "failed", label: "Not sent" }]} />
      <ul className="phone-card divide-y">
        {!recipients.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No one here.</li>}
        {recipients.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name || phone(p.phone)}</span>{p.name && <span className="block truncate text-xs text-muted-foreground">{phone(p.phone)}</span>}</span>
            <span className={`min-w-0 max-w-[55%] text-right text-xs ${p.status === "failed" ? "text-red-600" : "text-muted-foreground"}`}>
              {outcome(p)}{outcomeAt(p) && <span className="block tabular-nums">{fullTime(outcomeAt(p)!)}</span>}
            </span>
            {chats && p.leadId && <Link href={`/crm/leads/${p.leadId}`} aria-label={`Open ${p.name ?? "this person"} in the CRM`} title="Open in the CRM" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><MessageCircle className="w-4 h-4" /></Link>}
          </li>
        ))}
        {recipients.length === 300 && <li className="px-4 py-2.5 text-center text-xs text-muted-foreground">Showing the first 300.</li>}
      </ul>
      {b.status !== "sending" && <button type="button" onClick={remove} className="flex items-center gap-1.5 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete broadcast</button>}
      {sheet && (
        <PhoneSheet title="Follow up with" onClose={() => setSheet(false)}>
          <p className="mb-2 text-sm text-muted-foreground">This makes a new draft for the group you pick. Nothing goes until you send it.</p>
          <ul className="space-y-1.5">{groups.map((g) => <li key={g.id + (g.button ?? "")}><button type="button" onClick={() => follow(g.id, g.button)} className="flex min-h-11 w-full items-center justify-between rounded-xl border px-4 text-left text-sm font-medium hover:bg-muted"><span>{g.label}</span>{g.n != null && <span className="tabular-nums text-muted-foreground">{g.n.toLocaleString("en-IN")}</span>}</button></li>)}</ul>
        </PhoneSheet>
      )}
    </Page>
  );
}
