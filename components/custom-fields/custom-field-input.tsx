"use client";

import { useEffect, useState } from "react";
import { Dropdown } from "@/components/ui/dropdown";

export type CustomFieldDef = { id: string; key: string; label: string; type: string; options: string[] };

/** Loads the custom-field definitions fresh each time a form opens, so new fields show up straight away. */
export function useCustomFields(enabled = true) {
  const [fields, setFields] = useState<CustomFieldDef[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch("/api/custom-fields", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((f) => alive && setFields(Array.isArray(f) ? f : []))
      .catch(() => {});
    return () => { alive = false; };
  }, [enabled]);
  return fields;
}

const input = "w-full px-2.5 py-1.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

/** One input for a custom field, matching its type. */
export function CustomFieldInput({
  field, value, onChange, className = input,
}: { field: CustomFieldDef; value: string; onChange: (v: string) => void; className?: string }) {
  if (field.type === "long_text") {
    return <textarea className={className} rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
  }
  if (field.type === "select") {
    const opts = [...new Set([...field.options, ...(value && !field.options.includes(value) ? [value] : [])])];
    return (
      <Dropdown
        aria-label={field.label}
        value={value}
        onChange={onChange}
        placeholder="—"
        options={[{ value: "", label: "—" }, ...opts.map((o) => ({ value: o, label: o }))]}
      />
    );
  }
  return (
    <input
      className={className}
      type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "url" ? "url" : "text"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
