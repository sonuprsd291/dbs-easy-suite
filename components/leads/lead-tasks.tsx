"use client";

import { celebrate } from "@/lib/celebrate";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { Button } from "@/components/ui/button";
import { TaskItem, type TaskRow } from "./task-item";
import { DateTimeField } from "@/components/ui/datetime-field";

type Member = { id: string; name: string };

export function LeadTasks({ leadId, onChanged }: { leadId: string; onChanged?: () => void }) {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/tasks?leadId=${leadId}&status=all`, { cache: "no-store" });
      if (r.ok) setTasks(await r.json());
    } finally { setLoading(false); onChanged?.(); }
  }, [leadId, onChanged]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch("/api/team").then((r) => (r.ok ? r.json() : [])).then(setTeam).catch(() => {});
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || adding) return;
    setAdding(true); setError("");
    try {
      const r = await fetch("/api/tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, title, dueAt: due || null, assigneeId: assignee || undefined }),
      });
      if (!r.ok) { setError((await r.json().catch(() => ({}))).error || "Could not add task"); return; }
      setTitle(""); setDue("");
      await load();
    } finally { setAdding(false); }
  }

  async function toggle(t: TaskRow) {
    setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, done: x.done ? 0 : 1 } : x)));
    const r = await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: !t.done }),
    }).catch(() => null);
    await load();
    if (!r || !r.ok) setError("Could not update task");
    else if (!t.done) celebrate("Nice one ✓", false);
  }

  async function reschedule(t: TaskRow, dueAt: string | null) {
    const r = await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dueAt }) }).catch(() => null);
    if (!r || !r.ok) setError("Could not change the due time");
    await load();
  }

  async function remove(t: TaskRow) {
    setTasks((all) => all.filter((x) => x.id !== t.id));
    await fetch(`/api/tasks/${t.id}`, { method: "DELETE" }).catch(() => {});
    load();
  }

  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const field = "px-2.5 py-1.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

  return (
    <div className="space-y-5">
      <form onSubmit={add} className="space-y-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Add a task — e.g. Call back Thursday, send quote…" className={`w-full ${field}`} />
        <div className="flex flex-wrap items-center gap-2">
          <DateTimeField label="Due" value={due} onChange={setDue} className="w-full" />
          <div className="w-44">
            <Dropdown size="sm" aria-label="Assign to" value={assignee} onChange={setAssignee}
              options={[{ value: "", label: "Assign to me" }, ...team.map((m) => ({ value: m.id, label: m.name }))]} />
          </div>
          <Button type="submit" size="sm" className="ml-auto gap-1.5 bg-indigo-600 hover:bg-indigo-700" disabled={!title.trim() || adding}>
            {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Plus className="w-3.5 h-3.5" /> Add task</>}
          </Button>
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </form>

      {loading ? (
        <RowsSkeleton rows={3} />
      ) : tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No tasks yet.</p>
      ) : (
        <>
          <ul className="space-y-2">{open.map((t) => <TaskItem key={t.id} task={t} onToggle={toggle} onDelete={remove} onReschedule={reschedule} />)}</ul>
          {done.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Completed ({done.length})</p>
              <ul className="space-y-2">{done.map((t) => <TaskItem key={t.id} task={t} onToggle={toggle} onDelete={remove} />)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
