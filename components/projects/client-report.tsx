"use client";

/** DBS Easy Projects: month-end client report (on a project's Report tab, and per client under Client reports). */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, EyeOff, Printer } from "lucide-react";
import { api, btnGhost, btnPrimary, field, fmtDate, hours, Toast, todayISO, type Service } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type DoneItem = { title: string; count: number; dates: string[]; checklist: string[]; service?: string | null };
type OpenItem = { title: string; stage: string; dueDate: string | null; service?: string | null };
type ResultRow = { label: string; value: string };
type ProjectReport = {
  id: string; name: string; color: string; status: string; billingType: string; done: DoneItem[]; doneCount: number;
  inProgress: OpenItem[]; upcoming: OpenItem[]; minutes: number; timeByTask: { title: string; minutes: number }[]; hiddenCount: number;
};
type Report = {
  month: string; nextMonth: string; projects: ProjectReport[]; doneCount: number; minutes: number; hiddenCount: number; note: string;
  services: Service[]; results: Record<string, ResultRow[]>;
};
export type ReportData = {
  scope: { kind: "project" | "client"; id: string }; title: string; client: string | null; canEdit: boolean; report: Report;
  business: { name: string; address: string; phone: string; email: string; logo: string };
};
type Scope = { project: string } | { client: string };

const qs = (s: Scope) => ("project" in s ? `project=${encodeURIComponent(s.project)}` : `client=${encodeURIComponent(s.client)}`);
export const monthLabel = (m: string) => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const dayLabel = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
/** The month to report on, as yyyy-mm: this month from the 25th (month-end), otherwise last month. */
const defaultMonth = () => { const d = new Date(); if (d.getDate() < 25) { d.setDate(1); d.setMonth(d.getMonth() - 1); } return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

/** Month picker, options and preview of the report, with Print / PDF. */
export function ReportView({ scope, initialMonth }: { scope: Scope; initialMonth?: string }) {
  const [month, setMonth] = useState(initialMonth || defaultMonth());
  const [showHours, setShowHours] = useState(false);
  const [data, setData] = useState<ReportData | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const key = qs(scope);

  const load = useCallback(async () => {
    const r = await api<ReportData>(`/api/projects/report?${key}&month=${month}`);
    if (r.ok) { setData(r.data); setNote(r.data.report.note); setErr(""); } else { setData(null); setErr(r.data.error ?? "Couldn't load the report"); }
  }, [key, month]);
  useEffect(() => { void load(); }, [load]);

  async function saveNote() {
    if (!data || note === data.report.note) return;
    const r = await api(`/api/projects/report?${key}`, { method: "PUT", body: JSON.stringify({ month, note }) });
    if (r.ok) { setData({ ...data, report: { ...data.report, note } }); setMsg({ ok: true, text: "Note saved" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save the note" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 max-w-3xl">
        <label className="text-sm"><span className="block text-xs text-muted-foreground mb-1">Month</span>
          <input type="month" className={field + " w-44"} value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm pb-2"><input type="checkbox" className="w-4 h-4" checked={showHours} onChange={(e) => setShowHours(e.target.checked)} /> Show hours to the client</label>
        <a className={btnPrimary + " ml-auto"} href={`/projects/report/print?${key}&month=${month}${showHours ? "&hours=1" : ""}`} target="_blank" rel="noreferrer"
          aria-disabled={!data} onClick={(e) => { if (!data) e.preventDefault(); }}><Printer className="w-4 h-4" /> Print / PDF</a>
      </div>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {data && (
        <>
          {data.canEdit && (
            <label className="block max-w-3xl"><span className="block text-xs text-muted-foreground mb-1">Note for the client (highlights, results, next steps; optional)</span>
              <textarea className={field} rows={3} placeholder="e.g. Leads up 20% after the new landing page. Next month: festive campaign." value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} />
            </label>
          )}
          {data.canEdit && data.report.services.length > 0 && (
            <ResultsEditor key={`${key}|${month}`} services={data.report.services} initial={data.report.results}
              onSave={async (service, rows) => {
                const r = await api(`/api/projects/report?${key}`, { method: "PUT", body: JSON.stringify({ month, service, results: rows }) });
                if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save the results" }); return; }
                setData((d) => d && { ...d, report: { ...d.report, results: { ...d.report.results, [service]: rows.filter((x) => x.label.trim() && x.value.trim()) } } });
                setMsg({ ok: true, text: "Results saved" });
              }} />
          )}
          {data.report.hiddenCount > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><EyeOff className="w-3.5 h-3.5" />
              {data.report.hiddenCount} task{data.report.hiddenCount === 1 ? " is" : "s are"} hidden from this report (internal). Untick “Hide from client report” on a task to show it.</p>
          )}
          <div className="rounded-xl border bg-white text-slate-900 p-5 md:p-8 max-w-3xl shadow-sm"><ReportDoc data={{ ...data, report: { ...data.report, note } }} showHours={showHours} /></div>
        </>
      )}
      {!data && !err && <p className="text-sm text-muted-foreground">Loading…</p>}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

/** The report itself, as the client sees it (screen preview and print). */
export function ReportDoc({ data, showHours }: { data: ReportData; showHours: boolean }) {
  const r = data.report, b = data.business, many = data.scope.kind === "client";
  const heading = "text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5";
  return (
    <div className="space-y-6 text-sm">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL logo from Invoicing settings */}
          {b.logo && <img src={b.logo} alt="" className="h-12 w-auto max-w-[110px] object-contain shrink-0" />}
          <div className="min-w-0"><p className="text-base font-bold">{b.name}</p><p className="text-xs text-slate-500">{[b.phone, b.email].filter(Boolean).join(" · ")}</p></div>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">Monthly work report</p>
          <p className="font-medium">{monthLabel(r.month)}</p>
        </div>
      </header>
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <div><p className={heading}>For</p><p className="font-semibold">{data.client || data.title}</p>{!many && data.client && <p className="text-slate-600">{data.title}</p>}</div>
        <div><p className={heading}>Tasks completed</p><p className="text-xl font-bold tabular-nums">{r.doneCount}</p></div>
        {showHours && <div><p className={heading}>Time spent</p><p className="text-xl font-bold tabular-nums">{hours(r.minutes)}</p></div>}
        {many && <div><p className={heading}>Projects</p><p className="text-xl font-bold tabular-nums">{r.projects.length}</p></div>}
      </div>
      {r.note && <div className="rounded-lg bg-slate-50 border border-slate-200 p-3"><p className={heading}>Summary</p><p className="whitespace-pre-wrap">{r.note}</p></div>}
      {(r.services ?? []).some((s) => r.results?.[s.id]?.length) && (
        <div className="break-inside-avoid-page">
          <p className={heading}>Results in {monthLabel(r.month)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {r.services.filter((s) => r.results[s.id]?.length).map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-200 p-3">
                <p className="font-semibold mb-1">{s.name}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {r.results[s.id].map((x, i) => <div key={i} className="contents"><dt className="text-slate-500">{x.label}</dt><dd className="text-right font-semibold tabular-nums">{x.value}</dd></div>)}
                </dl>
              </div>
            ))}
          </div>
        </div>
      )}
      {!r.projects.length && <p className="text-slate-500">Nothing was recorded for {monthLabel(r.month)}.</p>}
      {r.projects.map((p) => (
        <section key={p.id} className="space-y-3 break-inside-avoid-page">
          {many && <h2 className="flex items-center gap-2 text-base font-bold border-b border-slate-200 pb-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />{p.name}</h2>}
          <div>
            <p className={heading}>Completed in {monthLabel(r.month)}</p>
            {p.done.length ? bySvc(p.done, r.services ?? []).map(([svc, items]) => (
              <div key={svc?.id ?? "-"} className="mb-2">
              {svc && <p className="text-sm font-semibold text-slate-700 mt-1">{svc.name} <span className="font-normal text-slate-500">· {items.reduce((n, d) => n + d.count, 0)} done</span></p>}
              <ul className="space-y-1.5">
                {items.map((d) => (
                  <li key={d.title} className="flex gap-2">
                    <span className="text-green-600 font-bold" aria-hidden>✓</span>
                    <div className="min-w-0">
                      <p>{d.title}{d.count > 1 && <span className="text-slate-500"> × {d.count}</span>} <span className="text-xs text-slate-500">({d.dates.map(dayLabel).join(", ")})</span></p>
                      {d.checklist.length > 0 && <p className="text-xs text-slate-500">{d.checklist.join(" · ")}</p>}
                    </div>
                  </li>
                ))}
              </ul>
              </div>
            )) : <p className="text-slate-500">No tasks completed this month.</p>}
          </div>
          {p.inProgress.length > 0 && <OpenList title="In progress" items={p.inProgress} heading={heading} services={r.services ?? []} />}
          {p.upcoming.length > 0 && <OpenList title={`Planned for ${monthLabel(r.nextMonth)}`} items={p.upcoming} heading={heading} services={r.services ?? []} />}
          {showHours && p.timeByTask.length > 0 && (
            <div>
              <p className={heading}>Time spent · {hours(p.minutes)}</p>
              <table className="w-full max-w-md"><tbody>
                {p.timeByTask.map((t) => <tr key={t.title} className="border-b border-slate-100"><td className="py-1 pr-3">{t.title}</td><td className="py-1 text-right tabular-nums">{hours(t.minutes)}</td></tr>)}
              </tbody></table>
            </div>
          )}
        </section>
      ))}
      <p className="pt-4 text-xs text-slate-400">Prepared{b.name ? ` by ${b.name}` : ""} on {fmtDate(todayISO())}</p>
    </div>
  );
}

/** Done work in service order (untagged last); a single untagged group when services aren't used. */
function bySvc(items: DoneItem[], services: Service[]): [Service | null, DoneItem[]][] {
  if (!services.length || !items.some((d) => d.service)) return [[null, items]];
  const out: [Service | null, DoneItem[]][] = services.map((s) => [s, items.filter((d) => d.service === s.id)] as [Service, DoneItem[]]).filter(([, l]) => l.length);
  const rest = items.filter((d) => !d.service || !services.some((s) => s.id === d.service));
  if (rest.length) out.push([{ id: "", name: "Other work" }, rest]);
  return out;
}

/** Month-end numbers per service, typed in by the team (saved when a field loses focus). */
function ResultsEditor({ services, initial, onSave }: { services: Service[]; initial: Record<string, ResultRow[]>; onSave: (service: string, rows: ResultRow[]) => void }) {
  const HINTS: Record<string, string[]> = { "website": ["Visitors", "Enquiries from the website"], "google-ads": ["Spend", "Clicks", "Leads", "Cost per lead"], "meta-ads": ["Spend", "Reach", "Leads", "Cost per lead"], "seo": ["Keywords in top 10", "Organic visitors", "Enquiries from Google"] };
  const start = (id: string) => (initial[id]?.length ? initial[id] : (HINTS[id] ?? ["", ""]).map((label) => ({ label, value: "" })));
  const [rows, setRows] = useState<Record<string, ResultRow[]>>(() => Object.fromEntries(services.map((s) => [s.id, start(s.id)])));
  const [open, setOpen] = useState(services.find((s) => initial[s.id]?.length)?.id ?? services[0]?.id ?? "");
  const saved = useRef<Record<string, string>>(Object.fromEntries(services.map((s) => [s.id, JSON.stringify(start(s.id))])));
  const commit = (id: string) => { const v = JSON.stringify(rows[id]); if (v !== saved.current[id]) { saved.current[id] = v; onSave(id, rows[id]); } };
  const set = (id: string, i: number, p: Partial<ResultRow>) => setRows((m) => ({ ...m, [id]: m[id].map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const cur = rows[open] ?? [];
  return (
    <section className="max-w-3xl rounded-xl border bg-card p-3 space-y-2">
      <p className="text-xs text-muted-foreground">Results for the client (optional): the month&apos;s numbers per service. Only lines with a value are shown on the report.</p>
      <div role="tablist" className="flex flex-wrap gap-1">
        {services.map((s) => <button key={s.id} role="tab" aria-selected={open === s.id} className={`rounded-full px-3 py-1 text-xs border ${open === s.id ? "bg-indigo-600 border-indigo-600 text-white" : "hover:bg-muted"}`} onClick={() => setOpen(s.id)}>{s.name}{(initial[s.id]?.length ?? 0) > 0 ? " ✓" : ""}</button>)}
      </div>
      <ul className="space-y-1.5">
        {cur.map((x, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_8rem] sm:grid-cols-[minmax(0,1fr)_10rem] gap-2">
            <input className={field} aria-label="What" placeholder="e.g. Leads" value={x.label} maxLength={60} onChange={(e) => set(open, i, { label: e.target.value })} onBlur={() => commit(open)} />
            <input className={field} aria-label={`${x.label || "Value"} this month`} placeholder="e.g. 42" value={x.value} maxLength={60} onChange={(e) => set(open, i, { value: e.target.value })} onBlur={() => commit(open)} />
          </li>
        ))}
      </ul>
      {cur.length < 12 && <button type="button" className="text-xs text-indigo-600 hover:underline" onClick={() => setRows((m) => ({ ...m, [open]: [...(m[open] ?? []), { label: "", value: "" }] }))}>+ Add a line</button>}
    </section>
  );
}

function OpenList({ title, items, heading, services }: { title: string; items: OpenItem[]; heading: string; services: Service[] }) {
  const svc = (id: string | null | undefined) => (id ? services.find((s) => s.id === id)?.name : undefined);
  return (
    <div>
      <p className={heading}>{title}</p>
      <ul className="space-y-1">
        {items.map((t, i) => <li key={i} className="flex gap-2"><span className="text-slate-400" aria-hidden>•</span><span>{t.title} <span className="text-xs text-slate-500">({[svc(t.service), t.stage, t.dueDate && `due ${dayLabel(t.dueDate)}`].filter(Boolean).join(", ")})</span></span></li>)}
      </ul>
    </div>
  );
}

/** Projects → Client reports: pick a client, see all their projects for the month. */
export function ClientReports() {
  const sp = useSearchParams();
  const router = useRouter();
  const [clients, setClients] = useState<{ id: string; name: string; projects: number }[] | null>(null);
  const client = sp.get("client") ?? "";
  useEffect(() => { api<{ clients: { id: string; name: string; projects: number }[] }>("/api/projects/report?clients=1").then((r) => setClients(r.ok ? r.data.clients : [])); }, []);
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-[1100px] mx-auto w-full p-4 md:p-8 space-y-4">
        <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Projects</Link>
        <div><h1 className="text-2xl font-bold">Client reports</h1><p className="text-sm text-muted-foreground">What you did for a client in a month, across all their projects. Print it or save it as a PDF to send.</p></div>
        {clients === null ? <p className="text-sm text-muted-foreground">Loading…</p> : !clients.length ? (
          <p className="text-sm text-muted-foreground">No client projects yet. Projects linked to a client from Contacts show up here.</p>
        ) : (
          <>
            <label className="block text-sm max-w-sm"><span className="block text-xs text-muted-foreground mb-1">Client</span>
              <SelectField className={field} value={client} onChange={(e) => router.replace(e.target.value ? `/projects/reports?client=${e.target.value}` : "/projects/reports", { scroll: false })}>
                <option value="">Choose a client…</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.projects} project{c.projects === 1 ? "" : "s"})</option>)}
              </SelectField>
            </label>
            {client && <ReportView key={client} scope={{ client }} initialMonth={sp.get("month") ?? undefined} />}
          </>
        )}
      </div>
    </div>
  );
}

/** Print page: the report alone, then the browser's print dialog (Save as PDF). */
export function ReportPrint() {
  const sp = useSearchParams();
  const [data, setData] = useState<ReportData | null>(null);
  const [err, setErr] = useState("");
  const showHours = sp.get("hours") === "1";
  const scope = sp.get("project") ? `project=${encodeURIComponent(sp.get("project")!)}` : `client=${encodeURIComponent(sp.get("client") ?? "")}`;
  const month = sp.get("month") ?? "";
  useEffect(() => { void api<ReportData>(`/api/projects/report?${scope}&month=${encodeURIComponent(month)}`).then((r) => (r.ok ? setData(r.data) : setErr(r.data.error ?? "Couldn't load the report"))); }, [scope, month]);
  useEffect(() => { if (data) { document.title = `${data.client || data.title} - ${monthLabel(data.report.month)} report`; setTimeout(() => window.print(), 300); } }, [data]);
  if (err) return <p className="p-8 text-sm text-red-600">{err}</p>;
  if (!data) return <p className="p-8 text-sm">Loading…</p>;
  return (
    <div className="min-h-screen bg-white text-slate-900 p-6 print:p-0">
      <style>{"@media print { @page { size: A4; margin: 14mm } body * { visibility: hidden } .report-doc, .report-doc * { visibility: visible } .report-doc { position: absolute; inset: 0 auto auto 0; width: 100% } .noprint { display: none } }"}</style>
      <div className="report-doc max-w-3xl mx-auto space-y-4">
        <div className="noprint flex gap-2"><button className={btnPrimary} onClick={() => window.print()}><Printer className="w-4 h-4" /> Print or save as PDF</button><button className={btnGhost} onClick={() => window.close()}>Close</button></div>
        <ReportDoc data={data} showHours={showHours} />
      </div>
    </div>
  );
}
