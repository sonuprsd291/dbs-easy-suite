"use client";

import { useEffect, useRef, useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { BUILTIN_FIELDS, fieldDefs, type CustomFieldLike, type FieldDef } from "@/lib/lead-fields";
import { inSelectList } from "@/components/ui/select-field";
import { useBranches } from "./use-branches";

/** What a lead card on the board shows. Saved per person in the browser; an admin can set the team default. */
export type CardView = { company: boolean; source: boolean; value: boolean; actions: boolean; date: boolean; owner: boolean; branch: boolean; extra: string[] };
export const DEFAULT_VIEW: CardView = { company: true, source: true, value: true, actions: true, date: true, owner: true, branch: false, extra: [] };

const KEY = "crm.cardView";
const EVT = "crm:cardview";

function parse(raw: string | null | undefined): CardView | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<CardView>;
    const b = (k: keyof Omit<CardView, "extra">) => (typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_VIEW[k]);
    return { company: b("company"), source: b("source"), value: b("value"), actions: b("actions"), date: b("date"), owner: b("owner"), branch: b("branch"),
      extra: Array.isArray(o.extra) ? o.extra.filter((x): x is string => typeof x === "string").slice(0, 8) : [] };
  } catch { return null; }
}

let defs: CustomFieldLike[] | null = null;
let defsLoading: Promise<void> | null = null;
function loadDefs() {
  if (!defsLoading) defsLoading = fetch("/api/custom-fields", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((f) => { defs = Array.isArray(f) ? f : []; }).catch(() => { defs = []; });
  return defsLoading;
}

export function useCardView() {
  const { cardView: teamRaw } = usePublicConfig();
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    window.addEventListener(EVT, f);
    void loadDefs().then(f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  const team = parse(teamRaw) ?? DEFAULT_VIEW;
  let mine: CardView | null = null;
  try { mine = typeof window !== "undefined" ? parse(window.localStorage.getItem(KEY)) : null; } catch { /* storage blocked */ }
  const all = fieldDefs(defs ?? []);
  return { view: mine ?? team, team, personal: !!mine, fields: all };
}

function save(v: CardView | null) {
  try { if (v) window.localStorage.setItem(KEY, JSON.stringify(v)); else window.localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(EVT));
}

// Fields that already have a place on the card, so they aren't offered again
const BASE = new Set(["name", "company", "value", "source", "createdAt"]);
const GROUPS: { title: string; match: (f: FieldDef) => boolean }[] = [
  { title: "Contact", match: (f) => ["phone", "email", "address", "city", "state", "country", "zip"].includes(f.key) },
  { title: "Custom fields", match: (f) => !!f.custom },
  { title: "Ads and tracking", match: (f) => !f.custom && !["phone", "email", "address", "city", "state", "country", "zip"].includes(f.key) },
];

export function CardViewMenu() {
  const { view, personal, fields } = useCardView();
  const { isAdmin } = useCurrentUser();
  const branches = useBranches();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !inSelectList(e.target)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const toggle = (k: keyof Omit<CardView, "extra">) => save({ ...view, [k]: !view[k] });
  const toggleExtra = (key: string) => {
    const has = view.extra.includes(key);
    if (!has && view.extra.length >= 8) { setMsg("Up to 8 extra fields"); return; }
    setMsg(""); save({ ...view, extra: has ? view.extra.filter((x) => x !== key) : [...view.extra, key] });
  };
  async function makeDefault() {
    setMsg("");
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "board.cardView": JSON.stringify(view) }) }).catch(() => null);
    if (r?.ok) { save(null); refreshPublicConfig(); setMsg("Saved for everyone"); } else setMsg("Could not save");
  }
  const rows: [keyof Omit<CardView, "extra">, string][] = [["company", "Company"], ["source", "Source badge"], ["value", "Deal value"], ["actions", "Call and WhatsApp buttons"], ["date", "Date added"], ["owner", "Owner"], ...(branches.length ? [["branch", "Branch"] as [keyof Omit<CardView, "extra">, string]] : [])];
  const Box = ({ on }: { on: boolean }) => <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-indigo-600 border-indigo-600 text-white" : "bg-background"}`}>{on && <Check className="w-3 h-3" />}</span>;

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Choose what cards show" aria-label="Choose what cards show"
        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs text-muted-foreground hover:text-foreground hover:bg-muted">
        <SlidersHorizontal className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Cards</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Card fields" className="pop-in origin-top-right absolute right-0 top-full mt-1 w-72 max-h-[70vh] overflow-y-auto rounded-lg border bg-popover text-popover-foreground shadow-lg p-2 text-sm z-40">
          <p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">Show on cards</p>
          {rows.map(([k, label]) => (
            <button key={k} type="button" role="checkbox" aria-checked={view[k]} onClick={() => toggle(k)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent text-left"><Box on={view[k]} />{label}</button>
          ))}
          {GROUPS.map((g) => {
            const list = fields.filter((f) => !BASE.has(f.key) && g.match(f) && (f.custom || BUILTIN_FIELDS.some((b) => b.key === f.key)));
            if (!list.length) return null;
            return (
              <div key={g.title}>
                <p className="px-2 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">{g.title}</p>
                {list.map((f) => (
                  <button key={f.key} type="button" role="checkbox" aria-checked={view.extra.includes(f.key)} onClick={() => toggleExtra(f.key)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent text-left"><Box on={view.extra.includes(f.key)} /><span className="min-w-0 break-words">{f.label}</span></button>
                ))}
              </div>
            );
          })}
          <div className="border-t mt-2 pt-2 flex flex-wrap items-center gap-2 px-1">
            {personal && <button type="button" onClick={() => { save(null); setMsg(""); }} className="text-xs text-indigo-600 hover:underline">Back to team default</button>}
            {isAdmin && <button type="button" onClick={makeDefault} className="text-xs text-indigo-600 hover:underline">Use this for everyone</button>}
            {!isAdmin && !personal && <span className="text-xs text-muted-foreground">Saved on this device</span>}
            {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
