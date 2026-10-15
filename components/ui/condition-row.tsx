"use client";

import { X } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { OPS, needsValue, type Cond, type FieldDef } from "@/lib/lead-fields";

const input = "w-full h-8 px-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

/** One "field · operator · value" condition. Used by assignment rules and list filters. */
export function ConditionRow({ defs, cond, onChange, onRemove }: { defs: FieldDef[]; cond: Cond; onChange: (c: Cond) => void; onRemove: () => void }) {
  const def = defs.find((d) => d.key === cond.field) ?? defs[0];
  const ops = OPS[def.type];
  const setField = (key: string) => {
    const d = defs.find((x) => x.key === key)!;
    onChange({ field: key, op: OPS[d.type][0].value, value: "" });
  };
  return (
    <div className="relative flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2.5 pr-9 sm:border-0 sm:bg-transparent sm:p-0 sm:pr-0">
      <div className="w-full sm:w-40"><Dropdown size="sm" aria-label="Field" value={def.key} onChange={setField} menuWidth="content"
        options={defs.map((d) => ({ value: d.key, label: d.label }))} /></div>
      <div className="w-full sm:w-40"><Dropdown size="sm" aria-label="Condition" value={ops.some((o) => o.value === cond.op) ? cond.op : ops[0].value} onChange={(op) => onChange({ ...cond, op })} menuWidth="content" options={ops} /></div>
      {needsValue(cond.op) && (
        <div className="w-full sm:w-44 min-w-0">
          {def.type === "select" ? (
            <Dropdown size="sm" aria-label="Value" value={cond.value} onChange={(value) => onChange({ ...cond, value })} placeholder="Choose…" menuWidth="content" options={def.options ?? []} />
          ) : (
            <input aria-label="Value" className={input} value={cond.value} onChange={(e) => onChange({ ...cond, value: e.target.value })}
              type={def.type === "number" || cond.op === "last_days" ? "number" : def.type === "date" ? "date" : "text"} placeholder={cond.op === "last_days" ? "e.g. 7" : "Value"} />
          )}
        </div>
      )}
      <button type="button" onClick={onRemove} aria-label="Remove condition" className="absolute top-2 right-2 sm:static p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-500"><X className="w-3.5 h-3.5" /></button>
    </div>
  );
}

export function newCond(defs: FieldDef[], field = "source"): Cond {
  const d = defs.find((x) => x.key === field) ?? defs[0];
  return { field: d.key, op: OPS[d.type][0].value, value: "" };
}
