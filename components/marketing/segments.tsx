"use client";

/** Segments: live groups of people picked by filters (stage, source, purchases, message activity). They update by themselves. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter, Loader2, Plus, Trash2, X } from "lucide-react";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { fieldDef, FIELDS, type OptionSource, type Rule, type SegmentRules } from "@/lib/marketing/fields";
import { api, Empty, Field, ghost, input, Notice, Page, primary, Seg, Title } from "./shared";

/** Which app the screen is in: its own pages, API and way of reaching people */
export type SegmentsIn = "email" | "whatsapp";
const IN = {
  email: { base: "/email/segments", api: "/api/email/segments", eyebrow: "Email marketing", reach: "People with an email address.", blocked: "of them unsubscribed or bounced and won't be emailed." },
  whatsapp: { base: "/whatsapp/segments", api: "/api/wa/segments", eyebrow: "WhatsApp marketing", reach: "People with a phone number.", blocked: "of them opted out and won't be messaged." },
};

type Options = Record<OptionSource, { id: string; name: string }[]>;
type Segment = { id: string; name: string; rules: SegmentRules; people: number };
type Data = { segments: Segment[]; fields: string[]; options: Options };
type Preview = { count: number; blocked: number; sample: { email?: string; phone?: string; name: string | null; company: string | null }[] };

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
/** "Lead source is any of Meta, Website" */
function words(r: Rule, options: Options): string {
  const f = fieldDef(r.field);
  if (!f) return "";
  const op = f.ops.find((o) => o.id === r.op)?.label ?? "";
  if (f.kind === "yesno") return `${f.label}: ${op}`;
  if (f.kind === "days") return op.includes("…") ? `${f.label} ${op.replace("…", `${r.value} days`)}` : `${f.label} ${op} ${r.value} days`;
  if (f.kind === "money") return `${f.label} ${op} ${rupees(Number(r.value) || 0)}`;
  const names = (Array.isArray(r.value) ? r.value : []).map((v) => options[f.options!].find((o) => o.id === v)?.name ?? v);
  return `${f.label} ${op} ${names.join(", ")}`;
}
const PRESETS: { name: string; needs: string[]; rules: SegmentRules }[] = [
  { name: "Open leads gone quiet", needs: ["stage_type", "lead_created", "email_opened"], rules: { match: "all", rules: [{ field: "stage_type", op: "in", value: ["open", "qualified"] }, { field: "lead_created", op: "not_within", value: 30 }, { field: "email_opened", op: "not_within", value: 30 }] } },
  { name: "Customers to win back", needs: ["last_paid"], rules: { match: "all", rules: [{ field: "last_paid", op: "not_within", value: 180 }] } },
  { name: "Interested but never bought", needs: ["bought", "email_clicked"], rules: { match: "all", rules: [{ field: "email_clicked", op: "within", value: 60 }, { field: "bought", op: "no" }] } },
  { name: "Lost leads to try again", needs: ["stage_type"], rules: { match: "all", rules: [{ field: "stage_type", op: "in", value: ["lost"] }, { field: "lead_created", op: "not_within", value: 60 }] } },
  { name: "Read your broadcast, never bought", needs: ["wa_read", "bought"], rules: { match: "all", rules: [{ field: "wa_read", op: "within", value: 30 }, { field: "bought", op: "no" }] } },
  { name: "Chatted lately, still open", needs: ["chatted", "stage_type"], rules: { match: "all", rules: [{ field: "chatted", op: "within", value: 30 }, { field: "stage_type", op: "in", value: ["open", "qualified"] }] } },
];

function useSegments(app: SegmentsIn) {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => { void api<Data>(IN[app].api).then((r) => r.ok && setData(r.data)); }, [app]);
  useEffect(load, [load]);
  return data;
}

export function Segments({ app }: { app: SegmentsIn }) {
  const at = IN[app];
  const router = useRouter();
  const data = useSegments(app);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  usePhoneAction({ label: "New segment", icon: Plus, onClick: () => router.push(`${at.base}/new`) });
  const presets = data ? PRESETS.filter((p) => p.needs.every((f) => data.fields.includes(f))) : [];
  async function preset(p: (typeof PRESETS)[number]) {
    const r = await api<{ segment: Segment }>(at.api, { method: "POST", body: JSON.stringify({ name: p.name, rules: p.rules }) });
    if (r.ok) router.push(`${at.base}/${r.data.segment.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
  }
  const add = <Link href={`${at.base}/new`} className={primary}><Plus className="w-4 h-4" /> New segment</Link>;
  return (
    <Page>
      <Title title="Segments" eyebrow={at.eyebrow} actions={<span className="max-md:hidden">{add}</span>} />
      <p className="text-sm text-muted-foreground">Groups that keep themselves up to date. When a lead changes stage or a customer pays, they join or leave by themselves.</p>
      {!data ? <div className="phone-card h-40 animate-pulse" /> : !data.segments.length ? (
        <Empty icon={Filter} title="No segments yet" text="Pick people by pipeline stage, source, purchases or what they did with your messages. Start with one of these, or build your own.">
          <div className="flex flex-wrap justify-center gap-2">{presets.map((p) => <button key={p.name} type="button" onClick={() => preset(p)} className={ghost}>{p.name}</button>)}{add}</div>
        </Empty>
      ) : (
        <>
          <ul className="space-y-2">
            {data.segments.map((s) => (
              <li key={s.id}><Link href={`${at.base}/${s.id}`} className="phone-card flex items-center gap-3 p-4 hover:bg-muted/60">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{s.name}</span><span className="line-clamp-2 text-sm text-muted-foreground">{s.rules.rules.map((r) => words(r, data.options)).join(s.rules.match === "all" ? " and " : " or ")}</span></span>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{s.people.toLocaleString("en-IN")} people</span>
              </Link></li>
            ))}
          </ul>
          {presets.some((p) => !data.segments.some((s) => s.name === p.name)) && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span className="text-muted-foreground">Ready-made:</span>{presets.filter((p) => !data.segments.some((s) => s.name === p.name)).map((p) => <button key={p.name} type="button" onClick={() => preset(p)} className="font-semibold text-indigo-600">{p.name}</button>)}</div>}
        </>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

const blank = (field: string): Rule => {
  const f = fieldDef(field)!;
  return { field, op: f.ops[0].id, ...(f.kind === "list" ? { value: [] } : f.kind === "days" ? { value: 30 } : f.kind === "money" ? { value: 10000 } : {}) };
};

export function SegmentEditor({ app, id }: { app: SegmentsIn; id: string }) {
  const at = IN[app];
  const router = useRouter();
  const data = useSegments(app);
  const isNew = id === "new";
  const [draft, setDraft] = useState<{ name: string; rules: SegmentRules } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const saved = data?.segments.find((s) => s.id === id);
  const cur = draft ?? (isNew ? (data ? { name: "", rules: { match: "all" as const, rules: [blank(data.fields[0])] } } : null) : saved ? { name: saved.name, rules: saved.rules } : null);
  const key = cur ? JSON.stringify(cur.rules) : "";
  useEffect(() => {
    if (!key) return;
    let stale = false;
    const t = setTimeout(() => {
      void api<Preview>(`${at.api}/preview`, { method: "POST", body: `{"rules":${key}}` }).then((r) => {
        if (stale) return;
        setPreview(r.ok ? r.data : null); setWhy(r.ok ? "" : r.data.error ?? "Couldn't check");
      });
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [key, at]);

  if (data && !isNew && !saved) return <Page><Title title="Segment" back={{ href: at.base, label: "Segments" }} /><p className="text-sm text-muted-foreground">This segment was deleted.</p></Page>;
  if (!cur || !data) return <Page><div className="phone-card h-64 animate-pulse" /></Page>;
  const setRules = (rules: Rule[], match = cur.rules.match) => setDraft({ ...cur, rules: { match, rules } });
  const setRule = (i: number, p: Partial<Rule>) => setRules(cur.rules.rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const fields = FIELDS.filter((f) => data.fields.includes(f.id));
  const groups = [...new Set(fields.map((f) => f.group))];

  async function save() {
    if (!cur) return;
    setBusy(true);
    const r = await api<{ segment: Segment }>(isNew ? at.api : `${at.api}/${id}`, { method: isNew ? "POST" : "PATCH", body: JSON.stringify(cur) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    router.push(at.base);
  }
  async function remove() {
    if (!window.confirm("Delete this segment? The people stay in your contacts.")) return;
    const r = await api(`${at.api}/${id}`, { method: "DELETE" });
    if (r.ok) router.push(at.base); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }
  return (
    <Page wide>
      <Title title={isNew ? "New segment" : saved!.name} back={{ href: at.base, label: "Segments" }}
        actions={<button type="button" onClick={save} disabled={busy || (!isNew && !draft)} className={primary}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Save</button>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Field label="Name"><input value={cur.name} onChange={(e) => setDraft({ ...cur, name: e.target.value })} placeholder="Meta leads, not yet bought" className={input} /></Field>
          {cur.rules.rules.length > 1 && <Seg label="How filters combine" value={cur.rules.match} onChange={(m) => setRules(cur.rules.rules, m)} items={[{ id: "all", label: "Fits every filter" }, { id: "any", label: "Fits any filter" }]} />}
          <ul className="space-y-2.5">
            {cur.rules.rules.map((r, i) => {
              const f = fieldDef(r.field);
              if (!f) return null;
              return (
                <li key={i} className="phone-card space-y-2.5 p-3.5">
                  <div className="flex gap-2">
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                      <select aria-label="Filter by" value={r.field} onChange={(e) => setRules(cur.rules.rules.map((x, j) => (j === i ? blank(e.target.value) : x)))} className={input}>
                        {!data.fields.includes(r.field) && <option value={r.field}>{f.label} (not available)</option>}
                        {groups.map((g) => <optgroup key={g} label={g}>{fields.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>)}
                      </select>
                      <select aria-label={`${f.label}: how to compare`} value={r.op} onChange={(e) => setRule(i, { op: e.target.value as Rule["op"] })} className={input}>{f.ops.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
                    </div>
                    {cur.rules.rules.length > 1 && <button type="button" onClick={() => setRules(cur.rules.rules.filter((_, j) => j !== i))} aria-label={`Remove the ${f.label} filter`} className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><X className="w-4 h-4" /></button>}
                  </div>
                  {f.kind === "list" && <Choices label={f.label} options={data.options[f.options!]} value={Array.isArray(r.value) ? r.value : []} onChange={(value) => setRule(i, { value })} />}
                  {(f.kind === "days" || f.kind === "money") && (
                    <label className="flex items-center gap-2 text-sm">{f.kind === "money" && "₹"}
                      <input type="number" min={f.kind === "days" ? 1 : 0} inputMode="numeric" aria-label={f.kind === "days" ? "Days" : "Amount in rupees"} value={typeof r.value === "number" && !Number.isNaN(r.value) ? r.value : ""} onChange={(e) => setRule(i, { value: e.target.value === "" ? undefined : Number(e.target.value) })} className={`${input} max-w-36`} />{f.kind === "days" && "days"}
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => setRules([...cur.rules.rules, blank(data.fields[0])])} disabled={cur.rules.rules.length >= 20} className={`${ghost} w-full`}><Plus className="w-4 h-4" /> Add a filter</button>
          {!isNew && <button type="button" onClick={remove} className="flex items-center gap-1.5 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete segment</button>}
        </div>
        <aside className="space-y-2" aria-live="polite">
          <div className="phone-card p-4">
            <p className="text-[13px] font-semibold text-muted-foreground">In it right now</p>
            <p className="text-3xl font-extrabold tabular-nums">{preview ? preview.count.toLocaleString("en-IN") : "–"}</p>
            <p className="text-xs text-muted-foreground">{why || (preview?.blocked ? `${preview.blocked.toLocaleString("en-IN")} ${at.blocked}` : at.reach)}</p>
          </div>
          {preview && preview.sample.length > 0 && (
            <ul className="phone-card divide-y">
              {preview.sample.slice(0, 8).map((p) => <li key={p.email ?? p.phone} className="px-4 py-2 text-sm"><span className="block truncate font-medium">{p.name || (p.email ?? p.phone)}</span><span className="block truncate text-xs text-muted-foreground">{p.email ?? p.phone}</span></li>)}
              {preview.count > 8 && <li className="px-4 py-2 text-xs text-muted-foreground">and {(preview.count - 8).toLocaleString("en-IN")} more</li>}
            </ul>
          )}
        </aside>
      </div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function Choices({ label, options, value, onChange }: { label: string; options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  // Keep choices that no longer exist (a deleted stage) visible, so they can be taken out
  const all = [...options, ...value.filter((v) => !options.some((o) => o.id === v)).map((v) => ({ id: v, name: `${v} (removed)` }))];
  if (!all.length) return <p className="text-sm text-muted-foreground">Nothing to choose from yet.</p>;
  return (
    <div role="group" aria-label={label} className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
      {all.map((o) => {
        const on = value.includes(o.id);
        return <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.id) : [...value, o.id])} className={`min-h-9 rounded-full border px-3 text-sm font-medium ${on ? "border-indigo-600 bg-indigo-600 text-white" : "bg-card text-muted-foreground hover:text-foreground"}`}>{o.name}</button>;
      })}
    </div>
  );
}
