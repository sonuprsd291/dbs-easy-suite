"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePhoneAction } from "@/components/mobile/phone-action";

import Link from "next/link";
import { ArrowLeft, CheckCheck, Loader2, Megaphone, Plus, Reply, Send, Square, Users, X, AlertCircle } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { useTeam } from "@/components/auth/use-team";
import { useCloseGuard } from "@/components/ui/close-guard";
import { WaTemplateFields, tplReady, type WaTpl } from "@/components/leads/wa-template-fields";
import { formatPhone } from "./chat-utils";
import { toast } from "@/lib/toast";
import { SelectField } from "@/components/ui/select-field";

type Counts = { queued: number; sent: number; delivered: number; read: number; failed: number; replied: number };
type Row = { id: string; name: string; template: string; status: "sending" | "done" | "cancelled"; total: number; createdAt: string; finishedAt: string | null; createdByName: string | null; counts: Counts };
type Recipient = { id: string; leadId: string | null; name: string | null; phone: string; status: string; error: string | null; sentAt: string | null; repliedAt: string | null };
type Audience = { stageIds: string[]; sources: string[]; owners: string[]; tags: string[]; createdDays: number; chattedOnly: boolean };
type Preview = { count: number; sample: string[]; skipped: { noPhone: number; optedOut: number; duplicate: number; neverChatted: number } };

const field = "w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm";
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
/** Delivered includes read; sent includes delivered and read. */
const reach = (c: Counts) => ({ sent: c.sent + c.delivered + c.read, delivered: c.delivered + c.read, read: c.read });

export function BroadcastsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  usePhoneAction({ label: "New broadcast", icon: Plus, onClick: () => setCreating(true) });
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/whatsapp/broadcasts", { cache: "no-store" }).catch(() => null);
    if (!r) { setErr("Couldn't reach the server"); return; }
    const j = await r.json().catch(() => null);
    if (!r.ok) { setErr(j?.error ?? "Couldn't load broadcasts"); setRows([]); return; }
    setRows(j); setErr("");
  }, []);
  useEffect(() => { load(); }, [load]);
  const sending = rows?.some((r) => r.status === "sending");
  useEffect(() => { if (!sending) return; const t = setInterval(load, 3000); return () => clearInterval(t); }, [sending, load]);

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-6">
          <header className="flex flex-wrap items-center gap-3">
            <Link href="/crm/inbox" className="p-1.5 -ml-1.5 rounded-lg hover:bg-muted text-muted-foreground" aria-label="Back to WhatsApp"><ArrowLeft className="w-5 h-5" /></Link>
            <div className="mr-auto">
              <h1 className="text-xl font-semibold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Broadcasts</h1>
              <p className="text-sm text-muted-foreground">Send an approved WhatsApp template to many leads at once, and see who got it, read it and replied.</p>
            </div>
            <button onClick={() => setCreating(true)} className="max-md:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-medium">
              <Plus className="w-4 h-4" /> New broadcast
            </button>
          </header>

          {err && <p role="alert" className="text-sm text-red-600 flex gap-1.5"><AlertCircle className="w-4 h-4 mt-0.5" />{err}</p>}
          {rows === null ? <div className="skeleton h-40 rounded-xl" /> : rows.length === 0 && !err ? (
            <div className="rounded-xl border border-dashed p-10 text-center space-y-2">
              <Megaphone className="w-8 h-8 mx-auto text-green-600 opacity-70" />
              <p className="font-medium">No broadcasts yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">Announce an offer, a new service or an event to a group of leads, for example everyone in Proposal sent, or leads tagged “Diwali”. People who replied STOP are always left out.</p>
              <button onClick={() => setCreating(true)} className="mt-2 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-medium"><Plus className="w-4 h-4" /> New broadcast</button>
            </div>
          ) : (
            <ul className="space-y-3">
              {rows.map((b) => {
                const r = reach(b.counts);
                const done = r.sent + b.counts.failed;
                const tpl = (() => { try { return JSON.parse(b.template).name as string; } catch { return ""; } })();
                return (
                  <li key={b.id}>
                    <button onClick={() => setOpen(b.id)} className="w-full text-left rounded-xl border bg-card p-4 hover:border-green-500/60 transition-colors space-y-3">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-medium mr-auto">{b.name}</span>
                        <StatusPill status={b.status} />
                        <span className="text-xs text-muted-foreground">{when(b.createdAt)}{b.createdByName ? ` · ${b.createdByName}` : ""} · {tpl}</span>
                      </div>
                      {b.status === "sending" && (
                        <div className="space-y-1">
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full bg-green-500 transition-all" style={{ width: `${pct(done, b.total)}%` }} /></div>
                          <p className="text-xs text-muted-foreground tabular-nums">Sending {done} of {b.total}…</p>
                        </div>
                      )}
                      <dl className="grid grid-cols-5 gap-1.5 sm:gap-2 text-sm">
                        <Stat label="People" value={b.total} />
                        <Stat label="Delivered" value={r.delivered} of={b.total} />
                        <Stat label="Read" value={r.read} of={b.total} />
                        <Stat label="Replied" value={b.counts.replied} of={b.total} tone="green" />
                        <Stat label="Failed" value={b.counts.failed} of={b.total} tone={b.counts.failed ? "red" : undefined} />
                      </dl>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </main>
      {creating && <NewBroadcast onClose={() => setCreating(false)} onSent={async () => { setCreating(false); await load(); }} />}
      {open && <Detail id={open} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}

function StatusPill({ status }: { status: Row["status"] }) {
  const s = { sending: ["Sending", "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"], done: ["Sent", "bg-muted text-muted-foreground"], cancelled: ["Stopped", "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"] }[status];
  return <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 ${s[1]}`}>{s[0]}</span>;
}

function Stat({ label, value, of, tone }: { label: string; value: number; of?: number; tone?: "green" | "red" }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2 max-sm:px-1.5 max-sm:text-center min-w-0">
      <dt className="text-[11px] text-muted-foreground truncate">{label}</dt>
      <dd className={`font-semibold tabular-nums max-sm:[&>span]:block max-sm:[&>span]:text-[10px] ${tone === "green" ? "text-green-700 dark:text-green-400" : tone === "red" ? "text-red-600" : ""}`}>
        {value.toLocaleString("en-IN")}{of ? <span className="text-xs font-normal text-muted-foreground"> · {pct(value, of)}%</span> : null}
      </dd>
    </div>
  );
}

function Chips({ options, value, onChange, empty }: { options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; empty: string }) {
  if (!options.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.id);
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
            className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? "bg-green-600 border-green-600 text-white" : "hover:bg-muted"}`}>{o.label}</button>
        );
      })}
    </div>
  );
}

function NewBroadcast({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const g = useCloseGuard(onClose, { open: true });
  const team = useTeam();
  const [tpl, setTpl] = useState<WaTpl>({ name: "", language: "en", params: [] });
  const [aud, setAud] = useState<Audience>({ stageIds: [], sources: [], owners: [], tags: [], createdDays: 0, chattedOnly: false });
  const [name, setName] = useState("");
  const [stages, setStages] = useState<{ id: string; name: string }[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [counting, setCounting] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/stages").then((r) => (r.ok ? r.json() : [])).then(setStages).catch(() => {});
    fetch("/api/tags").then((r) => (r.ok ? r.json() : [])).then(setTags).catch(() => {});
    fetch("/api/pipeline", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((st: { leads?: { source?: string | null }[] }[]) =>
      setSources([...new Set((Array.isArray(st) ? st.flatMap((s) => s.leads ?? []) : []).map((l) => l.source ?? "").filter(Boolean))].sort())).catch(() => {});
  }, []);

  const audKey = JSON.stringify(aud);
  useEffect(() => {
    setCounting(true); setSure(false);
    const t = setTimeout(async () => {
      const r = await fetch("/api/whatsapp/broadcasts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preview: true, audience: JSON.parse(audKey) }) }).catch(() => null);
      setPreview(r?.ok ? await r.json() : null); setCounting(false);
    }, 300);
    return () => clearTimeout(t);
  }, [audKey]);

  const set = <K extends keyof Audience>(k: K, v: Audience[K]) => { g.setDirty(true); setAud((a) => ({ ...a, [k]: v })); };
  const n = preview?.count ?? 0;
  const left = preview ? Object.entries(preview.skipped).filter(([, v]) => v > 0) : [];
  const LEFT: Record<string, string> = { noPhone: "no valid phone number", optedOut: "replied STOP", duplicate: "same number as another lead", neverChatted: "never messaged you" };

  async function send() {
    setBusy(true); setErr("");
    const r = await fetch("/api/whatsapp/broadcasts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, template: tpl, audience: aud }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error ?? "Couldn't start the broadcast"); return; }
    toast(`Sending to ${n.toLocaleString("en-IN")} people`);
    onSent();
  }

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={g.request}>
      <aside {...g.track} role="dialog" aria-label="New broadcast" onClick={(e) => e.stopPropagation()} className="w-full max-w-xl h-full bg-card shadow-xl flex flex-col">
        {g.bar}
        <div className="flex items-center gap-2 px-5 py-4 border-b">
          <Megaphone className="w-5 h-5 text-green-600" />
          <h2 className="font-semibold mr-auto">New broadcast</h2>
          <button data-no-dirty onClick={g.request} aria-label="Close" className="p-1.5 rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">1. Message</h3>
            <p className="text-xs text-muted-foreground">Broadcasts must use a template WhatsApp has approved. Use {"{{first_name}}"}, {"{{name}}"} or {"{{company}}"} in a value to personalise it.</p>
            <WaTemplateFields field={field} value={tpl} onChange={(v) => { g.setDirty(true); setTpl(v); }} quick="broadcast" />
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">2. Who gets it</h3>
            <p className="text-xs text-muted-foreground -mt-2">Leave a filter empty to include everyone.</p>
            <div className="space-y-1.5"><p className="text-xs font-medium">Stage</p>
              <Chips options={stages.map((s) => ({ id: s.id, label: s.name }))} value={aud.stageIds} onChange={(v) => set("stageIds", v)} empty="Loading…" /></div>
            <div className="space-y-1.5"><p className="text-xs font-medium">Tags</p>
              <Chips options={tags.map((t) => ({ id: t, label: t }))} value={aud.tags} onChange={(v) => set("tags", v)} empty="No tags used yet." /></div>
            <div className="space-y-1.5"><p className="text-xs font-medium">Source</p>
              <Chips options={sources.map((s) => ({ id: s, label: s }))} value={aud.sources} onChange={(v) => set("sources", v)} empty="No sources yet." /></div>
            <div className="space-y-1.5"><p className="text-xs font-medium">Owner</p>
              <Chips options={[...team.map((t) => ({ id: t.id, label: t.name })), { id: "none", label: "Unassigned" }]} value={aud.owners} onChange={(v) => set("owners", v)} empty="" /></div>
            <div className="flex flex-wrap gap-4 items-center text-sm">
              <label className="inline-flex items-center gap-2">Added
                <SelectField className="rounded-lg border bg-background px-2 py-1 text-sm" value={aud.createdDays} onChange={(e) => set("createdDays", Number(e.target.value))}>
                  <option value={0}>any time</option><option value={7}>in the last 7 days</option><option value={30}>in the last 30 days</option><option value={90}>in the last 90 days</option><option value={365}>in the last year</option>
                </SelectField>
              </label>
              <label className="inline-flex items-center gap-2"><input type="checkbox" className="accent-green-600" checked={aud.chattedOnly} onChange={(e) => set("chattedOnly", e.target.checked)} /> Only people who have messaged us</label>
            </div>
            <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-1" aria-live="polite">
              <p className="flex items-center gap-2 font-medium"><Users className="w-4 h-4 text-green-600" />{counting ? <Loader2 className="w-4 h-4 animate-spin" /> : `${n.toLocaleString("en-IN")} ${n === 1 ? "person" : "people"}`}</p>
              {!counting && preview?.sample.length ? <p className="text-xs text-muted-foreground">{preview.sample.join(", ")}{n > preview.sample.length ? ` and ${(n - preview.sample.length).toLocaleString("en-IN")} more` : ""}</p> : null}
              {!counting && left.length > 0 && <p className="text-xs text-muted-foreground">Left out: {left.map(([k, v]) => `${v} with ${LEFT[k]}`).join(", ")}.</p>}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">3. Send</h3>
            <input className={field} placeholder={`Name (optional), e.g. Diwali offer`} aria-label="Broadcast name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <p className="text-xs text-muted-foreground">WhatsApp charges per message for marketing templates, and a new number can start about 250–1,000 new conversations a day. Messages go out a few a second; you can stop at any time.</p>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-green-600" checked={sure} disabled={!n || !tpl.name} onChange={(e) => setSure(e.target.checked)} />
              <span>Send <b>{tpl.name || "this template"}</b> to <b>{n.toLocaleString("en-IN")}</b> {n === 1 ? "person" : "people"} now.</span></label>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          </section>
        </div>
        <div className="border-t p-4 flex gap-2 justify-end">
          <button data-no-dirty onClick={g.request} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Cancel</button>
          <button data-no-dirty onClick={send} disabled={!sure || busy || !n || !tplReady(tpl)} className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white px-4 py-2 text-sm font-medium disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send broadcast
          </button>
        </div>
      </aside>
    </div>
  );
}

const SHOW: Record<string, string> = { all: "Everyone", replied: "Replied", read: "Read", delivered: "Delivered", sent: "Sent", failed: "Failed", queued: "Waiting" };

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<(Row & { recipients: Recipient[] }) | null>(null);
  const [show, setShow] = useState("all");
  const load = useCallback(async () => {
    const r = await fetch(`/api/whatsapp/broadcasts/${id}`, { cache: "no-store" }).catch(() => null);
    if (r?.ok) setD(await r.json());
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (d?.status !== "sending") return; const t = setInterval(load, 3000); return () => clearInterval(t); }, [d?.status, load]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const list = useMemo(() => (d?.recipients ?? []).filter((r) => show === "all" || (show === "replied" ? !!r.repliedAt : r.status === show)), [d, show]);
  async function stop() {
    await fetch(`/api/whatsapp/broadcasts/${id}`, { method: "DELETE" }).catch(() => null);
    toast("Broadcast stopped"); load();
  }
  const ICON: Record<string, React.ReactNode> = {
    read: <CheckCheck className="w-3.5 h-3.5 text-sky-500" />, delivered: <CheckCheck className="w-3.5 h-3.5 text-muted-foreground" />,
    sent: <CheckCheck className="w-3.5 h-3.5 text-muted-foreground opacity-50" />, failed: <AlertCircle className="w-3.5 h-3.5 text-red-500" />, queued: <Loader2 className="w-3.5 h-3.5 text-muted-foreground" />,
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={onClose}>
      <aside role="dialog" aria-label="Broadcast details" onClick={(e) => e.stopPropagation()} className="w-full max-w-xl h-full bg-card shadow-xl flex flex-col">
        <div className="flex items-center gap-2 px-5 py-4 border-b">
          <h2 className="font-semibold mr-auto truncate">{d?.name ?? "Broadcast"}</h2>
          {d?.status === "sending" && <button onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-muted text-red-600"><Square className="w-3 h-3 fill-current" /> Stop sending</button>}
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-full hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        {!d ? <div className="p-5"><div className="skeleton h-40 rounded" /></div> : (
          <>
            <div className="px-5 pt-4 space-y-3">
              <dl className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-sm">
                <Stat label="People" value={d.total} />
                <Stat label="Delivered" value={reach(d.counts).delivered} of={d.total} />
                <Stat label="Read" value={reach(d.counts).read} of={d.total} />
                <Stat label="Replied" value={d.counts.replied} of={d.total} tone="green" />
                <Stat label="Failed" value={d.counts.failed} of={d.total} tone={d.counts.failed ? "red" : undefined} />
              </dl>
              <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
                {Object.entries(SHOW).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)}
                    className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border ${show === k ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>
                ))}
              </div>
            </div>
            <ul className="flex-1 overflow-y-auto px-3 pb-4">
              {list.length === 0 && <li className="text-center text-sm text-muted-foreground py-8">Nobody here.</li>}
              {list.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-2 py-2 border-b border-border/50 text-sm">
                  <span className="shrink-0" title={r.status}>{ICON[r.status] ?? null}</span>
                  <div className="min-w-0 flex-1">
                    {r.leadId ? <Link href={`/crm/leads/${r.leadId}`} className="font-medium hover:underline">{r.name ?? formatPhone(r.phone)}</Link> : <span className="font-medium">{r.name ?? formatPhone(r.phone)}</span>}
                    <span className="block text-xs text-muted-foreground truncate">{formatPhone(r.phone)}{r.error ? ` · ${r.error}` : ""}</span>
                  </div>
                  {r.repliedAt && <span className="shrink-0 inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-400"><Reply className="w-3 h-3" /> Replied</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
