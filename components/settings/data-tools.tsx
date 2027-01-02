"use client";

import { useCallback, useEffect, useState } from "react";
import { Database, Download, FileUp, History, Loader2, RefreshCw, Trash2, FileText, FlaskConical, ListChecks } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import type { LeadLog } from "@/lib/meta-lead-log";
import { useTeam } from "@/components/auth/use-team";
import { loadTemplates, type Template } from "@/components/leads/template-picker";
import { SelectField } from "@/components/ui/select-field";

const card = "rounded-xl border bg-card p-6 space-y-3";
const btn = "shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg border text-sm hover:bg-muted disabled:opacity-60 inline-flex items-center gap-1.5";
const primary = "shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60 inline-flex items-center gap-1.5";
const field = "w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function BackupCard() {
  const [list, setList] = useState<{ name: string; size: number; createdAt: string; canDownload: boolean }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => fetch("/api/system/backup", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  async function now() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/system/backup", { method: "POST" }).catch(() => null);
    setMsg(r?.ok ? "Backup created." : "Could not create a backup.");
    setBusy(false); load();
  }
  return (
    <>
    <div className={card}>
      <div className="flex items-start gap-3">
        <Database className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="min-w-0 mr-auto">
          <h2 className="text-base font-semibold">Backups</h2>
          <p className="text-sm text-muted-foreground mt-0.5">A copy of your database is saved every night and the last 14 are kept. Download one now and then and keep it somewhere other than this server.</p>
        </div>
        <button onClick={now} disabled={busy} className={primary}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Back up now</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
      {list === null ? <div className="skeleton h-16 rounded-lg" /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No backups yet. The first one is made within a few minutes of the app starting.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm max-h-60 overflow-y-auto">
          {list.map((b) => (
            <li key={b.name} className="flex items-center gap-3 px-3 py-2">
              <span className="truncate">{when(b.createdAt)}</span>
              <span className="text-xs text-muted-foreground">{size(b.size)}</span>
              {b.canDownload && <a href={`/api/system/backup?download=${encodeURIComponent(b.name)}`} className="ml-auto text-indigo-600 hover:underline inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Download</a>}
            </li>
          ))}
        </ul>
      )}
      {list?.some((b) => !b.canDownload) && <p className="text-sm text-muted-foreground">Only the Owner can download backups.</p>}
      <p className="text-xs text-muted-foreground">Backups hold your leads, users and settings. Uploaded files and WhatsApp media are stored beside the database in <code>/data</code> and aren&apos;t in these copies. See <code>docs/OPERATIONS.md</code> for restoring and off-server copies.</p>
    </div>
    <ConnectionSnapshotsCard />
    </>
  );
}

/** Copies of the connection settings and tokens, saved before each one-click connect, with one-click restore */
function ConnectionSnapshotsCard() {
  const [list, setList] = useState<{ id: string; at: string; reason: string; keys: number }[] | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const load = useCallback(() => fetch("/api/connect/snapshots", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then(setList).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  async function post(body: object, key: string) {
    setBusy(key); setMsg("");
    const r = await fetch("/api/connect/snapshots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) setMsg(d.error || "Could not do that");
    else if ("restored" in d) setMsg(`Connections restored: ${d.restored} setting${d.restored === 1 ? "" : "s"} put back${d.removed ? `, ${d.removed} removed` : ""}. Reload the page to see them.`);
    else setMsg("Snapshot saved.");
    load();
  }
  function restore(id: string, at: string) {
    if (!confirm(`Put every connection setting and token (Meta, Instagram & Facebook, WhatsApp, Google, email, LinkedIn) back as it was on ${when(at)}? The present ones are saved first, so this can be undone too.`)) return;
    void post({ restore: id }, id);
  }
  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <History className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="min-w-0 mr-auto">
          <h2 className="text-base font-semibold">Connection snapshots</h2>
          <p className="text-sm text-muted-foreground mt-0.5">A copy of every connection setting and token is saved before each &ldquo;Continue with …&rdquo; sign-in or disconnect. Restore one to undo a connection. Leads and everything else stay as they are.</p>
        </div>
        <button onClick={() => post({ save: true }, "save")} disabled={!!busy} className={btn}>{busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />} Save snapshot now</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
      {list === null ? <div className="skeleton h-16 rounded-lg" /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No snapshots yet. One is saved the next time a connection changes, or save one now.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm max-h-60 overflow-y-auto">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2">
              <span className="shrink-0">{when(s.at)}</span>
              <span className="truncate text-muted-foreground">{s.reason}</span>
              <button onClick={() => restore(s.id, s.at)} disabled={!!busy} className={`${btn} ml-auto`}>{busy === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Restore</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const FIELDS: { key: string; label: string; guess: RegExp }[] = [
  { key: "name", label: "Name *", guess: /^(full\s*name|name|lead\s*name|customer)/i },
  { key: "phone", label: "Phone", guess: /phone|mobile|whatsapp|contact\s*no/i },
  { key: "email", label: "Email", guess: /e-?mail/i },
  { key: "company", label: "Company", guess: /company|business|organi[sz]ation/i },
  { key: "value", label: "Deal value", guess: /value|amount|budget|price/i },
  { key: "source", label: "Source", guess: /^source|channel/i },
  { key: "notes", label: "Notes", guess: /note|remark|comment|message/i },
  { key: "utmCampaign", label: "Campaign", guess: /campaign/i },
];

export function ImportExportCard() {
  const team = useTeam();
  const [stages, setStages] = useState<{ id: string; name: string }[]>([]);
  const [custom, setCustom] = useState<{ key: string; label: string }[]>([]);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [stageId, setStageId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [dups, setDups] = useState<"skip" | "create">("skip");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [fileName, setFileName] = useState("");

  useEffect(() => {
    fetch("/api/stages").then((r) => (r.ok ? r.json() : [])).then(setStages).catch(() => {});
    fetch("/api/custom-fields").then((r) => (r.ok ? r.json() : [])).then((d) => setCustom(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);

  const all = [...FIELDS, ...custom.map((c) => ({ key: `custom:${c.key}`, label: c.label, guess: new RegExp(`^${c.label.replace(/[^\w ]/g, "")}$`, "i") }))];

  async function pick(f: File | undefined) {
    setResult("");
    if (!f) return;
    if (f.size > 8 * 1048576) { setResult("That file is over 8 MB. Split it into smaller files."); return; }
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2) { setResult("No rows found. Export your sheet as CSV and try again."); return; }
    const head = parsed[0];
    const m: Record<string, number> = {};
    for (const fd of all) { const i = head.findIndex((h, idx) => fd.guess.test(h.trim()) && !Object.values(m).includes(idx)); if (i >= 0) m[fd.key] = i; }
    setMap(m); setRows(parsed); setFileName(f.name);
  }

  async function run() {
    if (!rows) return;
    setBusy(true); setResult("");
    const r = await fetch("/api/leads/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows, mapping: map, stageId: stageId || undefined, assignedTo: assignedTo || undefined, duplicates: dups }) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    if (!r?.ok) { setResult(d?.error || "Import failed"); return; }
    setResult(`Imported ${d.created} lead${d.created === 1 ? "" : "s"}${d.skipped ? ` · ${d.skipped} duplicate${d.skipped === 1 ? "" : "s"} skipped` : ""}${d.invalid ? ` · ${d.invalid} row${d.invalid === 1 ? "" : "s"} had no name` : ""}.`);
    setRows(null);
  }

  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <FileUp className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="min-w-0 mr-auto">
          <h2 className="text-base font-semibold">Import &amp; export leads</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Bring leads in from a spreadsheet or another CRM (CSV), or download everything as CSV.</p>
        </div>
        <button type="button" onClick={() => { window.location.href = "/api/leads/export"; }} className={btn}><Download className="w-3.5 h-3.5" /> Export CSV</button>
      </div>

      {!rows ? (
        <label className="flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed py-6 text-sm text-muted-foreground cursor-pointer hover:bg-muted/40">
          <FileUp className="w-5 h-5" />
          <span>Choose a CSV file to import</span>
          <span className="text-xs">First row = column titles · up to 5,000 rows</span>
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      ) : (
        <div className="space-y-4">
          <p className="text-sm"><span className="font-medium">{fileName}</span> · {rows.length - 1} rows. Match your columns:</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {all.map((fd) => (
              <label key={fd.key} className="flex items-center gap-2 text-sm min-w-0">
                <span className="w-28 shrink-0 truncate">{fd.label}</span>
                <SelectField className={field} value={map[fd.key] ?? ""} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === "") delete n[fd.key]; else n[fd.key] = Number(e.target.value); return n; })}>
                  <option value="">— skip —</option>
                  {rows[0].map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </SelectField>
              </label>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-sm space-y-1"><span className="text-muted-foreground text-xs">Put in stage</span>
              <SelectField className={field} value={stageId} onChange={(e) => setStageId(e.target.value)}><option value="">First stage</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField></label>
            <label className="text-sm space-y-1"><span className="text-muted-foreground text-xs">Assign to</span>
              <SelectField className={field} value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}><option value="">Nobody (assign later)</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField></label>
            <label className="text-sm space-y-1"><span className="text-muted-foreground text-xs">If phone/email already exists</span>
              <SelectField className={field} value={dups} onChange={(e) => setDups(e.target.value as "skip" | "create")}><option value="skip">Skip it</option><option value="create">Import anyway</option></SelectField></label>
          </div>
          <div className="rounded-lg border overflow-x-auto">
            <table className="text-xs w-full"><tbody>
              {rows.slice(0, 4).map((r, i) => <tr key={i} className={i === 0 ? "font-medium bg-muted/50" : "border-t"}>{r.slice(0, 6).map((c, j) => <td key={j} className="px-2 py-1 max-w-[10rem] truncate">{c}</td>)}</tr>)}
            </tbody></table>
          </div>
          <div className="flex gap-2">
            <button onClick={run} disabled={busy || map.name === undefined} className={primary}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Import {rows.length - 1} rows</button>
            <button onClick={() => setRows(null)} className={btn}>Cancel</button>
          </div>
          <p className="text-xs text-muted-foreground">Imported leads don&apos;t send ad conversions or notifications.</p>
        </div>
      )}
      {result && <p role="status" className="text-sm">{result}</p>}
    </div>
  );
}

export function AuditCard() {
  const [rows, setRows] = useState<{ id: string; userName: string | null; action: string; detail: string | null; createdAt: string }[] | null>(null);
  useEffect(() => { fetch("/api/audit", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then(setRows).catch(() => setRows([])); }, []);
  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <History className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div><h2 className="text-base font-semibold">Admin activity log</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Who changed settings, added or removed people, deleted leads, imported, exported or downloaded backups. Kept for a year.</p></div>
      </div>
      {rows === null ? <div className="skeleton h-24 rounded-lg" /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : (
        <div className="rounded-lg border max-h-80 overflow-auto">
          <table className="w-full text-xs"><tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0 align-top">
                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{when(r.createdAt)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.userName ?? "System"}</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">{r.action}</td>
                <td className="px-3 py-2 break-words min-w-[10rem]">{r.detail}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </div>
  );
}

export function TemplatesCard() {
  const [items, setItems] = useState<Template[]>([]);
  const [edit, setEdit] = useState<Partial<Template> | null>(null);
  const [error, setError] = useState("");
  const load = () => loadTemplates(true).then(setItems);
  useEffect(() => { loadTemplates(true).then(setItems); }, []);
  async function save() {
    if (!edit) return;
    setError("");
    const r = await fetch("/api/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit) }).catch(() => null);
    if (!r?.ok) { setError((await r?.json().catch(() => ({})))?.error || "Could not save"); return; }
    setEdit(null); load();
  }
  async function remove(id: string) { await fetch(`/api/templates?id=${id}`, { method: "DELETE" }); load(); }
  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <FileText className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="mr-auto"><h2 className="text-base font-semibold">Message templates</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Saved replies your team can insert in WhatsApp and email. Use <code>{"{{first_name}}"}</code>, <code>{"{{name}}"}</code>, <code>{"{{company}}"}</code> and <code>{"{{my_name}}"}</code>.</p></div>
        {!edit && <button onClick={() => setEdit({ channel: "any", name: "", body: "" })} className={primary}>New template</button>}
      </div>
      {edit && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
            <input className={field} placeholder="Template name" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} />
            <SelectField className={field} value={edit.channel ?? "any"} onChange={(e) => setEdit({ ...edit, channel: e.target.value as Template["channel"] })}>
              <option value="any">WhatsApp &amp; email</option><option value="whatsapp">WhatsApp only</option><option value="email">Email only</option></SelectField>
          </div>
          {edit.channel !== "whatsapp" && <input className={field} placeholder="Email subject (optional)" value={edit.subject ?? ""} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} maxLength={200} />}
          <textarea className={field + " resize-y"} rows={5} placeholder={"Hi {{first_name}}, thanks for your interest…"} value={edit.body ?? ""} onChange={(e) => setEdit({ ...edit, body: e.target.value })} maxLength={4000} />
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2"><button onClick={save} className={primary}>Save template</button><button onClick={() => { setEdit(null); setError(""); }} className={btn}>Cancel</button></div>
        </div>
      )}
      {items.length === 0 && !edit ? <p className="text-sm text-muted-foreground">No templates yet.</p> : (
        <ul className="divide-y rounded-lg border text-sm">
          {items.map((t) => (
            <li key={t.id} className="flex items-start gap-3 px-3 py-2">
              <div className="min-w-0 mr-auto"><p className="font-medium truncate">{t.name} <span className="text-xs font-normal text-muted-foreground">· {t.channel === "any" ? "WhatsApp & email" : t.channel}</span></p>
                <p className="text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap">{t.body}</p></div>
              <button onClick={() => setEdit(t)} className="text-indigo-600 hover:underline shrink-0">Edit</button>
              <button onClick={() => remove(t.id)} aria-label={`Delete ${t.name}`} className="text-muted-foreground hover:text-red-500 shrink-0"><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DemoCard() {
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch("/api/system/demo", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => setCount(d?.count ?? 0)).catch(() => setCount(0)), []);
  useEffect(() => { load(); }, [load]);
  async function go(method: "POST" | "DELETE") { setBusy(true); await fetch("/api/system/demo", { method }).catch(() => {}); setBusy(false); load(); }
  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <FlaskConical className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="mr-auto"><h2 className="text-base font-semibold">Sample data</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Add 12 pretend leads to look around, or to demo the CRM. They never trigger automations, emails or messages, and you can remove them in one click.</p></div>
        {count ? <button onClick={() => go("DELETE")} disabled={busy} className={btn}><Trash2 className="w-3.5 h-3.5" /> Remove {count} sample leads</button>
          : <button onClick={() => go("POST")} disabled={busy || count === null} className={btn}>Add sample leads</button>}
      </div>
    </div>
  );
}

export function MetaSyncCard() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  // Default: the 1st of last month, so "this month and last month"
  const [from, setFrom] = useState(() => { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth() - 1, 1)).toISOString().slice(0, 10); });
  const [log, setLog] = useState<LeadLog | null>(null);
  const load = useCallback(() => fetch("/api/meta/leads/sync", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setLog).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const via = { connect: "DBS sign-in", app: "your own Meta app" };
  const result = { created: "Added to the pipeline", duplicate: "Already received", failed: "Failed" };
  async function go() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/meta/leads/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from }) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    setMsg(r?.ok ? `Checked ${d.checked} leads from ${from} onwards · ${d.created} were missing and are now in the CRM${d.fixed ? ` · ${d.fixed} had their date corrected` : ""}${d.errors ? ` · ${d.errors} failed` : ""}.` : d?.error || "Could not reach Meta");
    load();
  }
  return (
    <div className={card}>
      <div className="flex flex-wrap sm:flex-nowrap items-start gap-3">
        <RefreshCw className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="mr-auto min-w-0 flex-1"><h2 className="text-base font-semibold">Catch up on missed Instant Form leads</h2>
          <p className="text-sm text-muted-foreground mt-0.5">If the CRM was offline or the webhook failed, this asks Meta for every lead created on or after the date below (up to a year back) and adds any that are missing. It also runs by itself every 6 hours once a Page ID is saved above.</p>
          <label className="mt-2 flex items-center gap-2 text-sm">From date
            <input type="date" value={from} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setFrom(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-sm" />
          </label></div>
        <button onClick={go} disabled={busy || !from} className={btn}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Fetch missed leads</button>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {log && <div className="border-t pt-3 space-y-1.5">
        <h3 className="text-sm font-medium">Last leads received from Meta</h3>
        {!log.recent.length && <p className="text-sm text-muted-foreground">None since this list was added.</p>}
        {log.recent.map((l, i) => (
          <p key={i} className="text-sm break-words"><span className="text-muted-foreground">{when(l.at)} · via {via[l.via]} · </span>
            <span className={l.result === "failed" ? "text-red-600" : ""}>{result[l.result]}{l.error ? `: ${l.error}` : ""}</span></p>
        ))}
        {log.refused.map((r) => (
          <p key={r.via} className="text-sm break-words text-amber-700 dark:text-amber-300">{when(r.at)} · an event via {via[r.via]} was refused. {r.reason}</p>
        ))}
      </div>}
    </div>
  );
}


type MapRow = { name: string; label: string; sample: string; count: number; saved: string | null; auto: string | null };
type MapTarget = { value: string; label: string; group: string };

/** Choose which CRM field each Instant Form question fills, and re-file answers on leads that already came in. */
export function MetaMappingCard() {
  const [rows, setRows] = useState<MapRow[] | null>(null);
  const [targets, setTargets] = useState<MapTarget[]>([]);
  const [map, setMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  async function load() {
    const r = await fetch("/api/meta/leads/mapping").catch(() => null);
    if (!r?.ok) { setRows([]); return; }
    const d = await r.json();
    setRows(d.questions); setTargets(d.targets);
    setMap(Object.fromEntries((d.questions as MapRow[]).filter((q) => q.saved).map((q) => [q.name, q.saved as string])));
  }
  useEffect(() => { void load(); }, []);
  async function save(apply: boolean) {
    setBusy(apply ? "apply" : "save"); setMsg("");
    const r = await fetch("/api/meta/leads/mapping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ map }) }).catch(() => null);
    if (!r?.ok) { setBusy(""); setMsg("Could not save"); return; }
    if (apply) {
      const a = await fetch("/api/meta/leads/mapping/apply", { method: "POST" }).then((x) => x.json()).catch(() => null);
      setMsg(a ? `Saved. Filed ${a.moved} answers on ${a.leads} existing leads.` : "Saved, but filing existing leads failed");
    } else setMsg("Saved. New leads will use these choices.");
    setBusy(""); void load();
  }
  const sel = "h-9 w-full rounded-lg border bg-background px-2 text-sm";
  return (
    <div className={card}>
      <div className="flex items-start gap-3">
        <ListChecks className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
        <div className="mr-auto"><h2 className="text-base font-semibold">Instant Form field mapping</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Choose which CRM field each form question fills. Name, phone and email are matched for you. Questions that match a custom field by name are filled automatically too; use this to fix the rest. Create custom fields under Settings → Pipeline &amp; fields first.</p></div>
      </div>
      {rows === null ? <p className="text-sm text-muted-foreground">Loading questions…</p>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">No extra questions seen yet. They show up here after the first lead with custom questions arrives, or once your Page ID and leads token are saved above.</p>
        : (
          <ul className="divide-y rounded-lg border">
            {rows.map((q) => (
              <li key={q.name} className="grid gap-2 px-3 py-3 sm:grid-cols-[1fr_14rem] sm:items-center">
                <div className="min-w-0">
                  <div className="text-sm font-medium break-words">{q.label}</div>
                  <div className="text-xs text-muted-foreground break-words">{q.sample ? `e.g. “${q.sample.slice(0, 60)}”` : q.name}{q.count ? ` · ${q.count} leads not filed` : ""}</div>
                </div>
                <SelectField value={map[q.name] ?? ""} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value) n[q.name] = e.target.value; else delete n[q.name]; return n; })} className={sel} aria-label={`Field for ${q.label}`}>
                  <option value="">{q.auto ? "Automatic (matched by name)" : "Automatic (not matched)"}</option>
                  {["Built-in", "Custom fields"].map((g) => <optgroup key={g} label={g}>{targets.filter((t) => t.group === g).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</optgroup>)}
                  <option value="ignore">Don&apos;t save this answer</option>
                </SelectField>
              </li>
            ))}
          </ul>
        )}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => save(false)} disabled={!!busy || !rows?.length} className={btn}>{busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Save mapping</button>
        <button onClick={() => save(true)} disabled={!!busy || rows === null} className={btn}>{busy === "apply" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Save and fix existing leads</button>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </div>
  );
}
