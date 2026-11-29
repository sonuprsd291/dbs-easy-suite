"use client";

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { SelectField } from "@/components/ui/select-field";

export type Template = { id: string; name: string; channel: "any" | "whatsapp" | "email"; subject: string | null; body: string };

let cache: Promise<Template[]> | null = null;
export function loadTemplates(fresh = false) {
  if (fresh || !cache) cache = fetch("/api/templates", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  return cache;
}

/** Fills {{name}}, {{first_name}}, {{company}}, {{phone}} and {{my_name}}. */
export function fillTemplate(text: string, lead: { name?: string; company?: string | null; phone?: string | null }, myName = "") {
  const name = lead.name ?? "";
  const vars: Record<string, string> = { name, first_name: name.split(" ")[0] ?? "", company: lead.company ?? "", phone: lead.phone ?? "", my_name: myName };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

export function TemplatePicker({ channel, lead, onPick }: {
  channel: "whatsapp" | "email";
  lead: { name?: string; company?: string | null; phone?: string | null };
  onPick: (t: { subject: string; body: string }) => void;
}) {
  const { user } = useCurrentUser();
  const [items, setItems] = useState<Template[]>([]);
  useEffect(() => { loadTemplates().then((t) => setItems(t.filter((x) => x.channel === "any" || x.channel === channel))); }, [channel]);
  if (!items.length) return null;
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <FileText className="w-3.5 h-3.5" />
      <SelectField aria-label="Insert a template" className="bg-transparent border rounded-md px-1.5 py-1 text-xs max-w-[10rem]" value=""
        onChange={(e) => {
          const t = items.find((x) => x.id === e.target.value);
          if (t) onPick({ subject: fillTemplate(t.subject ?? "", lead, user?.name), body: fillTemplate(t.body, lead, user?.name) });
        }}>
        <option value="">Template…</option>
        {items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </SelectField>
    </label>
  );
}
