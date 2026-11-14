"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { api, BILLING, btnGhost, btnPrimary, field, PRIORITY, Toast, useConfirm, useMeta, type BillingType, type Priority, type Stage } from "./shared";

type TTask = { title: string; dueInDays: number | null; priority: Priority; repeat: "none" | "weekly" | "monthly"; checklist: string[] };
type Template = { id: string; name: string; billingType: BillingType; amount: number; tasks: TTask[] };
type Msg = { ok: boolean; text: string } | null;

export function ProjectsSettings() {
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-6">
        <div><h1 className="text-2xl font-bold">Project settings</h1><p className="text-sm text-muted-foreground">Set the board up the way your business works.</p></div>
        <Columns setMsg={setMsg} />
        <Templates setMsg={setMsg} />
        <p className="text-xs text-muted-foreground">Who can use Projects, and as Manager or Member, is set per person in Settings → Team.</p>
      </div>
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

function Columns({ setMsg }: { setMsg: (m: Msg) => void }) {
  const { refresh } = useMeta();
  const [cols, setCols] = useState<Stage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  useEffect(() => { api<{ stages: Stage[] }>("/api/projects/settings").then((r) => r.ok && setCols(r.data.stages)); }, []);
  if (!cols) return <div className="skeleton h-40 rounded-xl" />;

  const move = (i: number, d: number) => { const c = [...cols]; [c[i], c[i + d]] = [c[i + d], c[i]]; setCols(c); };
  async function save() {
    setBusy(true);
    const r = await api<{ stages: Stage[] }>("/api/projects/settings", { method: "PUT", body: JSON.stringify({ stages: cols }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setCols(r.data.stages); refresh();
    setMsg({ ok: true, text: "Columns saved" });
  }
  async function remove(i: number) {
    if (!(await confirm({ title: `Remove “${cols![i].name}”?`, body: `Tasks in it move to “${cols![i === 0 ? 1 : 0].name}” when you save.`, action: "Remove column" }))) return;
    setCols(cols!.filter((_, j) => j !== i));
  }
  return (
    <section className="rounded-xl border bg-card p-4 md:p-6 space-y-4">
      <div><h2 className="font-semibold">Task columns</h2><p className="text-sm text-muted-foreground">The steps a task moves through on every project&apos;s board. New tasks start in the first column. Tick the columns that mean the work is finished.</p></div>
      <ol className="space-y-2">
        {cols.map((c, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
            <span className="w-6 text-center text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <input className={field + " flex-1 min-w-[140px]"} aria-label={`Column ${i + 1} name`} value={c.name} maxLength={40} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <label className={`flex items-center gap-1.5 text-sm ${i === 0 ? "opacity-50" : ""}`}><input type="checkbox" disabled={i === 0} checked={c.done} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} /> Done</label>
            <button aria-label="Move up" disabled={i === 0} className="p-1.5 rounded hover:bg-muted disabled:opacity-30" onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /></button>
            <button aria-label="Move down" disabled={i === cols.length - 1} className="p-1.5 rounded hover:bg-muted disabled:opacity-30" onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /></button>
            <button aria-label="Remove column" disabled={cols.length <= 2} className="p-1.5 rounded hover:bg-muted disabled:opacity-30" onClick={() => remove(i)}><Trash2 className="w-4 h-4" /></button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button className={btnGhost} disabled={cols.length >= 10} onClick={() => setCols([...cols.slice(0, -1), { id: "", name: "", done: false }, cols[cols.length - 1]])}><Plus className="w-4 h-4" /> Add column</button>
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save columns"}</button>
      </div>
      <p className="text-xs text-muted-foreground">Examples: a salon “Booked → In chair → Paid”, an agency “To do → Doing → Client review → Done”, a workshop “Received → Repairing → Ready → Delivered”.</p>
      {dialog}
    </section>
  );
}

const blankTask = (): TTask => ({ title: "", dueInDays: null, priority: "normal", repeat: "none", checklist: [] });

function Templates({ setMsg }: { setMsg: (m: Msg) => void }) {
  const { refresh } = useMeta();
  const [list, setList] = useState<Template[] | null>(null);
  const [edit, setEdit] = useState<Template | null>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ templates: Template[] }>("/api/projects/templates").then((r) => setList(r.ok ? r.data.templates : []));
  useEffect(() => { load(); }, []);

  async function save(t: Template) {
    const r = await api<Template>("/api/projects/templates", { method: "POST", body: JSON.stringify({ ...t, id: t.id || undefined }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setEdit(null); load(); refresh();
    setMsg({ ok: true, text: `Template “${r.data.name}” saved` });
  }
  async function del(t: Template) {
    if (!(await confirm({ title: `Delete “${t.name}”?`, body: "Projects already made from it are not changed.", action: "Delete template", danger: true }))) return;
    await api(`/api/projects/templates?id=${t.id}`, { method: "DELETE" });
    load(); refresh();
  }

  return (
    <section className="rounded-xl border bg-card p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto"><h2 className="font-semibold">Project templates</h2><p className="text-sm text-muted-foreground">Ready-made task lists for work you do again and again. Pick one when starting a project. You can also save any project as a template from its ⋯ menu.</p></div>
        {!edit && <button className={btnGhost} onClick={() => setEdit({ id: "", name: "", billingType: "fixed", amount: 0, tasks: [blankTask()] })}><Plus className="w-4 h-4" /> New template</button>}
      </div>
      {edit ? <TemplateEditor t={edit} onCancel={() => setEdit(null)} onSave={save} /> : list === null ? <div className="skeleton h-20 rounded-lg" /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 mr-auto"><p className="font-medium truncate">{t.name}</p><p className="text-xs text-muted-foreground">{BILLING[t.billingType].label} · {t.tasks.length} task{t.tasks.length === 1 ? "" : "s"}</p></div>
              <button className={btnGhost} onClick={() => setEdit(t)}>Edit</button>
              <button aria-label={`Delete ${t.name}`} className="p-2 rounded-lg hover:bg-muted" onClick={() => del(t)}><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </section>
  );
}

function TemplateEditor({ t, onCancel, onSave }: { t: Template; onCancel: () => void; onSave: (t: Template) => void }) {
  const [v, setV] = useState<Template>({ ...t, tasks: t.tasks.map((x) => ({ ...blankTask(), ...x, checklist: x.checklist ?? [] })) });
  const [amount, setAmount] = useState(t.amount ? String(t.amount / 100) : "");
  const setTask = (i: number, p: Partial<TTask>) => setV({ ...v, tasks: v.tasks.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const small = "rounded-lg border bg-background px-2 py-1.5 text-sm";
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...v, amount: v.billingType === "none" ? 0 : Math.round(Number(amount || 0) * 100), tasks: v.tasks.filter((x) => x.title.trim()) }); }}>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="space-y-1 sm:col-span-3"><span className="block text-xs font-medium text-muted-foreground">Template name</span><input className={field} required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Logo design" /></label>
        <label className="space-y-1"><span className="block text-xs font-medium text-muted-foreground">Billing</span>
          <select className={field} value={v.billingType} onChange={(e) => setV({ ...v, billingType: e.target.value as BillingType })}>{Object.entries(BILLING).map(([k, b]) => <option key={k} value={k}>{b.label}</option>)}</select></label>
        {v.billingType !== "none" && <label className="space-y-1"><span className="block text-xs font-medium text-muted-foreground">{BILLING[v.billingType].amountLabel} (optional)</span><input className={field} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Tasks: “Due after” counts days from the project&apos;s start date.</p>
        <ol className="space-y-2">
          {v.tasks.map((x, i) => (
            <li key={i} className="rounded-lg border p-2 space-y-2">
              <div className="flex gap-2">
                <input className={field} aria-label={`Task ${i + 1}`} placeholder="Task title" value={x.title} onChange={(e) => setTask(i, { title: e.target.value })} />
                <button type="button" aria-label="Remove task" className="p-2 rounded hover:bg-muted" onClick={() => setV({ ...v, tasks: v.tasks.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <label className="flex items-center gap-1 text-xs text-muted-foreground">Due after<input className={small + " w-16"} type="number" min="0" value={x.dueInDays ?? ""} onChange={(e) => setTask(i, { dueInDays: e.target.value === "" ? null : Number(e.target.value) })} />days</label>
                <select aria-label="Priority" className={small} value={x.priority} onChange={(e) => setTask(i, { priority: e.target.value as Priority })}>{Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select>
                <select aria-label="Repeat" className={small} value={x.repeat} onChange={(e) => setTask(i, { repeat: e.target.value as TTask["repeat"] })}><option value="none">Once</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
              </div>
              <textarea className={field + " text-xs"} rows={Math.max(1, x.checklist.length)} placeholder="Checklist (one item per line, optional)" value={x.checklist.join("\n")} onChange={(e) => setTask(i, { checklist: e.target.value.split("\n") })} />
            </li>
          ))}
        </ol>
        <button type="button" className={btnGhost} onClick={() => setV({ ...v, tasks: [...v.tasks, blankTask()] })}><Plus className="w-4 h-4" /> Add task</button>
      </div>
      <div className="flex gap-2"><button className={btnPrimary}>Save template</button><button type="button" className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
