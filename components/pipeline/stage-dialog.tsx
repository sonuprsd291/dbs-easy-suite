"use client";

import { w } from "@/lib/words";
import { useCloseGuard } from "@/components/ui/close-guard";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dropdown } from "@/components/ui/dropdown";
import type { Stage } from "./pipeline-board";

export const STAGE_TYPE_OPTIONS: { value: Stage["type"]; label: string; hint: string }[] = [
  { value: "open", label: "In progress", hint: "No ad event is sent." },
  { value: "qualified", label: "Qualified", hint: "Sends the Qualified event to Meta and Google Ads." },
  { value: "won", label: "Won / Converted", hint: "Sends Qualified and Converted (with deal value)." },
  { value: "lost", label: "Lost", hint: "Excluded from pipeline value. No ad event is sent." },
];

const SWATCHES = ["#6366f1", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#f59e0b", "#f97316", "#ef4444", "#ec4899", "#8b5cf6", "#64748b"];

interface Props {
  /** null = create a new stage */
  stage: Stage | null;
  stages: Stage[];
  onClose: () => void;
  onChanged: () => void;
  /** Where a new stage goes (0 = first); omitted = last */
  position?: number;
}

export function StageDialog({ stage, stages, onClose, onChanged, position }: Props) {
  const g = useCloseGuard(onClose);
  const [name, setName] = useState(stage?.name ?? "");
  const [color, setColor] = useState(stage?.color ?? "#6366f1");
  const [type, setType] = useState<Stage["type"]>(stage?.type ?? "open");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const others = stages.filter((s) => s.id !== stage?.id);
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? "");

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        setError(e.error || "Something went wrong");
        return;
      }
      onChanged();
      onClose();
    } catch {
      setError("Network error — try again");
    } finally {
      setBusy(false);
    }
  }

  const save = () => {
    if (!name.trim()) return setError("Stage name is required");
    if (stage) call(`/api/stages/${stage.id}`, "PATCH", { name, color, type });
    else call("/api/stages", "POST", { name, color, type, position });
  };

  const leadCount = stage?.leads.length ?? 0;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4 fade-in-fast" onClick={g.request}>
      <div {...g.track} className="pop-in w-full max-w-md bg-card rounded-xl shadow-2xl border" onClick={(e) => e.stopPropagation()}>
        {g.bar && <div className="p-3 pb-0">{g.bar}</div>}
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h2 className="font-semibold">{stage ? "Edit stage" : "Add stage"}</h2>
            {!stage && position !== undefined && (
              <p className="text-xs text-muted-foreground">
                {position === 0 ? `Goes first, before ${stages[0]?.name ?? "the others"}` : position >= stages.length ? `Goes last, after ${stages[stages.length - 1]?.name ?? "the others"}` : `Goes between ${stages[position - 1]?.name} and ${stages[position]?.name}`}
              </p>
            )}
          </div>
          <Button data-no-dirty variant="ghost" size="icon" className="h-7 w-7" onClick={g.request}><X className="w-4 h-4" /></Button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input autoFocus value={name} maxLength={40} placeholder="e.g. Site visit, Demo booked, Negotiation"
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
          </div>

          <div className="space-y-1.5">
            <Label>Color</Label>
            <div className="flex flex-wrap items-center gap-2">
              {SWATCHES.map((c) => (
                <button key={c} type="button" aria-label={c} onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full border-2 ${color === c ? "border-foreground" : "border-transparent"}`}
                  style={{ backgroundColor: c }} />
              ))}
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-7 h-7 rounded cursor-pointer p-0" aria-label="Custom color" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>What does this stage mean?</Label>
            <Dropdown aria-label="Stage type" value={type} onChange={(v) => setType(v as Stage["type"])} options={STAGE_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
            <p className="text-xs text-muted-foreground">{STAGE_TYPE_OPTIONS.find((o) => o.value === type)?.hint}</p>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {stage && confirmDelete && (
            <div className="rounded-lg border border-red-300 dark:border-red-900 p-3 space-y-2 text-sm">
              <p>
                Delete <b>{stage.name}</b>?{leadCount > 0 && <> Its {leadCount} lead{leadCount === 1 ? "" : "s"} will move to:</>}
              </p>
              {leadCount > 0 && (
                <Dropdown aria-label={w("Move leads to")} value={moveTo} onChange={setMoveTo} options={others.map((o) => ({ value: o.id, label: o.name, color: o.color }))} />
              )}
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => call(`/api/stages/${stage.id}?moveTo=${moveTo}`, "DELETE")}>
                  Delete stage
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-4 border-t">
          {stage && others.length > 0 && !confirmDelete ? (
            <Button variant="ghost" size="sm" className="text-red-500 hover:text-red-600" onClick={() => setConfirmDelete(true)}>Delete</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700" disabled={busy} onClick={save}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : stage ? "Save" : "Add stage"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
