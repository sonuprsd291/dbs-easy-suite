"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";

export type TaskRow = {
  id: string; leadId: string | null; leadName: string | null; title: string; dueAt: string | null;
  done: number; assigneeId: string | null; assigneeName: string | null;
};

export function dueState(t: TaskRow): "overdue" | "today" | "later" | "none" {
  if (!t.dueAt) return "none";
  const due = new Date(t.dueAt);
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (due.getTime() < dayStart) return "overdue";
  if (due.getTime() < dayStart + 86400000) return "today";
  return "later";
}

const DUE_STYLE = {
  overdue: "text-red-600 dark:text-red-400",
  today: "text-amber-600 dark:text-amber-400",
  later: "text-muted-foreground",
  none: "text-muted-foreground",
};

export function TaskItem({
  task, showLead, onToggle, onDelete,
}: { task: TaskRow; showLead?: boolean; onToggle: (t: TaskRow) => void; onDelete: (t: TaskRow) => void }) {
  const state = task.done ? "none" : dueState(task);
  return (
    <li className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 group">
      <input
        type="checkbox"
        checked={!!task.done}
        onChange={() => onToggle(task)}
        aria-label={`Mark "${task.title}" ${task.done ? "not done" : "done"}`}
        className="mt-1 w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className={`text-sm break-words ${task.done ? "line-through text-muted-foreground" : ""}`}>{task.title}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs mt-0.5">
          {task.dueAt && (
            <span className={DUE_STYLE[state]}>
              {state === "overdue" ? "Overdue · " : state === "today" ? "Today · " : "Due "}
              {new Date(task.dueAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
            </span>
          )}
          {task.assigneeName && <span className="text-muted-foreground">{task.assigneeName}</span>}
          {showLead && task.leadId && (
            <Link href={`/leads/${task.leadId}`} className="text-indigo-600 hover:underline">{task.leadName}</Link>
          )}
        </div>
      </div>
      <button onClick={() => onDelete(task)} aria-label="Delete task"
        className="p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-500">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </li>
  );
}
