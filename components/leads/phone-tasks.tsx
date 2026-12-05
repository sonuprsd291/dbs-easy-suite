"use client";

/**
 * Tasks on a phone: overdue first, then today, then later. A big tick to finish one, a clock to move it
 * (later today, tomorrow, next week, or a time you pick) and a New task button that asks only for what and when.
 */
import { useState } from "react";
import Link from "next/link";
import { Check, Clock, ListChecks, Plus, Trash2 } from "lucide-react";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { PhoneHeader, PhoneSheet } from "@/components/mobile/ui";
import { DateTimeField, formatDue } from "@/components/ui/datetime-field";
import { dueState, type TaskRow } from "./task-item";

type Scope = "mine" | "all";

const at = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
const laterToday = () => { const d = new Date(Date.now() + 3 * 3600e3); d.setMinutes(0, 0, 0); return d.toISOString(); };
const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(10, 0, 0, 0); return d.toISOString(); };
const QUICK = [
  { label: "Later today", at: laterToday },
  { label: "Tomorrow 10 am", at: () => at(1, 10) },
  { label: "Next week", at: nextMonday },
];

export function PhoneTasks({ tasks, loading, scope, onScope, onDone, onMove, onDelete, onCreate }: {
  tasks: TaskRow[]; loading: boolean; scope: Scope; onScope: (s: Scope) => void;
  onDone: (t: TaskRow) => void; onMove: (t: TaskRow, dueAt: string | null) => void; onDelete: (t: TaskRow) => void;
  onCreate: (title: string, dueAt: string | null) => Promise<boolean>;
}) {
  const [moving, setMoving] = useState<TaskRow | null>(null);
  const [pick, setPick] = useState("");
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(null);
  const [dueLabel, setDueLabel] = useState("Today 6 pm");
  const [saving, setSaving] = useState(false);
  usePhoneAction({ label: "New task", icon: Plus, onClick: () => { setTitle(""); setDue(at(0, 18)); setDueLabel("Today 6 pm"); setAdding(true); } });

  const groups = [
    { key: "overdue", title: "Overdue", red: true, items: tasks.filter((t) => dueState(t) === "overdue") },
    { key: "today", title: "Today", items: tasks.filter((t) => dueState(t) === "today") },
    { key: "later", title: "Upcoming", items: tasks.filter((t) => dueState(t) === "later") },
    { key: "none", title: "No due date", items: tasks.filter((t) => dueState(t) === "none") },
  ].filter((g) => g.items.length);

  const row = (t: TaskRow) => {
    const st = dueState(t);
    return (
      <li key={t.id} className="flex items-center gap-3 px-3.5 py-3">
        <button type="button" onClick={() => onDone(t)} aria-label={`Mark "${t.title}" done`} className="m-press grid size-10 shrink-0 place-items-center rounded-full border-2 border-border text-transparent active:border-green-500 active:bg-green-500 active:text-white"><Check className="w-4 h-4" strokeWidth={3} /></button>
        {t.leadId ? (
          <Link href={`/crm/leads/${t.leadId}`} className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold">{t.title}</span>
            <Sub t={t} st={st} scope={scope} />
          </Link>
        ) : (
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{t.title}</span><Sub t={t} st={st} scope={scope} /></span>
        )}
        <button type="button" onClick={() => { setPick(t.dueAt ?? ""); setMoving(t); }} aria-label={`Reschedule "${t.title}"`} className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><Clock className="w-[18px] h-[18px]" /></button>
      </li>
    );
  };

  return (
    <div className="pb-28">
      <PhoneHeader title="Tasks" actions={
        <div className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1 text-[13px] font-semibold" role="tablist" aria-label="Whose tasks">
          {(["mine", "all"] as const).map((s) => (
            <button key={s} role="tab" aria-selected={scope === s} onClick={() => onScope(s)} className={`m-press h-8 rounded-full px-3.5 ${scope === s ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>{s === "mine" ? "Mine" : "Everyone"}</button>
          ))}
        </div>
      } />
      <div className="space-y-5 px-4">
        {loading ? [0, 1, 2].map((i) => <div key={i} className="phone-card h-16 animate-pulse" />)
          : groups.length === 0 ? (
            <div className="phone-card px-6 py-10 text-center">
              <ListChecks className="mx-auto w-8 h-8 text-muted-foreground" />
              <p className="mt-2 font-semibold">Nothing to do 🎉</p>
              <p className="mt-1 text-sm text-muted-foreground">Tap New task to add one.</p>
            </div>
          ) : groups.map((g) => (
            <section key={g.key}>
              <h2 className={`m-group-label ${g.red ? "!text-red-600 dark:!text-red-400" : ""}`}>{g.title} · {g.items.length}</h2>
              <ul className="phone-card divide-y divide-border/60 overflow-hidden">{g.items.map(row)}</ul>
            </section>
          ))}
      </div>

      {moving && (
        <PhoneSheet title="Move to" onClose={() => setMoving(null)}>
          <div className="space-y-4 pb-2">
            <div className="m-list">
              {QUICK.map((q) => <button key={q.label} type="button" className="m-row w-full text-left" onClick={() => { onMove(moving, q.at()); setMoving(null); }}><Clock className="w-[18px] h-[18px] text-muted-foreground" /><span className="flex-1">{q.label}</span></button>)}
            </div>
            <div className="space-y-2">
              <DateTimeField label="Pick a time" value={pick} onChange={setPick} />
              <button type="button" disabled={!pick} onClick={() => { onMove(moving, pick || null); setMoving(null); }} className="m-press h-12 w-full rounded-2xl bg-indigo-600 font-semibold text-white disabled:opacity-50">Save time</button>
            </div>
            <button type="button" onClick={() => { onDelete(moving); setMoving(null); }} className="m-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-border/60 bg-card text-sm font-semibold text-red-600 dark:text-red-400"><Trash2 className="w-4 h-4" /> Delete task</button>
          </div>
        </PhoneSheet>
      )}

      {adding && (
        <PhoneSheet title="New task" onClose={() => setAdding(false)}>
          <form className="space-y-4 pb-2" onSubmit={async (e) => { e.preventDefault(); if (!title.trim()) return; setSaving(true); const ok = await onCreate(title.trim(), due); setSaving(false); if (ok) setAdding(false); }}>
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" aria-label="Task" maxLength={300}
              className="h-12 w-full rounded-2xl border border-border/60 bg-card px-4 text-[16px] outline-none focus:ring-2 focus:ring-indigo-500" />
            <div>
              <p className="m-group-label">When</p>
              <div className="flex flex-wrap gap-2">
                {[{ label: "Today 6 pm", at: () => at(0, 18) }, ...QUICK.slice(1), { label: "No date", at: () => null }].map((q) => (
                  <button key={q.label} type="button" onClick={() => { setDue(q.at()); setDueLabel(q.label); }} aria-pressed={dueLabel === q.label}
                    className={`m-press h-9 rounded-full px-3.5 text-sm font-semibold ${dueLabel === q.label ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/60 bg-card"}`}>{q.label}</button>
                ))}
              </div>
            </div>
            <button type="submit" disabled={!title.trim() || saving} className="m-press h-12 w-full rounded-2xl bg-indigo-600 font-semibold text-white disabled:opacity-50">{saving ? "Adding…" : "Add task"}</button>
          </form>
        </PhoneSheet>
      )}
    </div>
  );
}

function Sub({ t, st, scope }: { t: TaskRow; st: ReturnType<typeof dueState>; scope: Scope }) {
  const bits = [t.leadName, scope === "all" ? t.assigneeName : null].filter(Boolean).join(" · ");
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
      {bits && <span className="truncate">{bits}</span>}
      {t.dueAt && <span className={`shrink-0 ${st === "overdue" ? "font-semibold text-red-600 dark:text-red-400" : st === "today" ? "font-semibold text-amber-600 dark:text-amber-400" : ""}`}>{bits ? "· " : ""}{formatDue(t.dueAt)}</span>}
    </span>
  );
}
