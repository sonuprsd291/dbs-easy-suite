"use client";

import { w } from "@/lib/words";
import { celebrate } from "@/lib/celebrate";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { TaskItem, dueState, type TaskRow } from "./task-item";
import { usePhone } from "@/components/mobile/use-phone";
import { PhoneTasks } from "./phone-tasks";
import { toast } from "@/lib/toast";

type Scope = "mine" | "all";

/** Everyone's to-do list across leads: overdue first, then today, then later. */
export function TasksView() {
  const [scope, setScope] = useState<Scope>("mine");
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/tasks?status=open${scope === "mine" ? "&assignee=me" : ""}`, { cache: "no-store" });
      if (r.ok) setTasks(await r.json());
    } finally { setLoading(false); }
  }, [scope]);
  useEffect(() => { setLoading(true); load(); }, [load]);

  async function toggle(t: TaskRow) {
    setTasks((all) => all.filter((x) => x.id !== t.id));
    await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: true }) }).catch(() => {});
    celebrate(["Nice one ✓", "Done and dusted ✓", "One less thing ✓", "Crushed it ✓"][Math.floor(Math.random() * 4)], false, {
      label: "Undo",
      run: async () => { await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: false }) }).catch(() => {}); load(); },
    });
    load();
  }
  async function reschedule(t: TaskRow, dueAt: string | null) {
    await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dueAt }) }).catch(() => {});
    load();
  }
  async function remove(t: TaskRow) {
    setTasks((all) => all.filter((x) => x.id !== t.id));
    await fetch(`/api/tasks/${t.id}`, { method: "DELETE" }).catch(() => {});
    load();
  }

  async function create(title: string, dueAt: string | null) {
    const r = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, dueAt }) }).catch(() => null);
    if (!r?.ok) { toast("Couldn't add the task"); return false; }
    toast("Task added"); load(); return true;
  }

  const phone = usePhone();
  if (phone) return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <PhoneTasks tasks={tasks} loading={loading} scope={scope} onScope={setScope} onDone={toggle} onMove={reschedule} onDelete={remove} onCreate={create} />
      </main>
    </div>
  );

  const groups: { title: string; items: TaskRow[] }[] = [
    { title: "Overdue", items: tasks.filter((t) => dueState(t) === "overdue") },
    { title: "Today", items: tasks.filter((t) => dueState(t) === "today") },
    { title: "Upcoming", items: tasks.filter((t) => dueState(t) === "later") },
    { title: "No due date", items: tasks.filter((t) => dueState(t) === "none") },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto p-4 md:p-8">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-2xl font-bold">Tasks</h1>
              <p className="text-sm text-muted-foreground">{w("Add tasks from a lead's page.")}</p>
            </div>
            <div className="inline-flex rounded-lg border p-0.5 text-sm">
              {(["mine", "all"] as const).map((s) => (
                <button key={s} onClick={() => setScope(s)}
                  className={`px-3 py-1 rounded-md ${scope === s ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>
                  {s === "mine" ? "Mine" : "Everyone"}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <RowsSkeleton rows={3} />
          ) : groups.length === 0 ? (
            <p className="text-center text-muted-foreground py-16">Nothing to do. 🎉</p>
          ) : (
            <div className="space-y-6">
              {groups.map((g) => (
                <section key={g.title} className="space-y-2">
                  <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{g.title} · {g.items.length}</h2>
                  <ul className="space-y-2">{g.items.map((t) => <TaskItem key={t.id} task={t} showLead onToggle={toggle} onDelete={remove} onReschedule={reschedule} />)}</ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
