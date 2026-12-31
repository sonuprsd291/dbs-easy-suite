"use client";

/** Booking pages: links customers open to pick a free time with you or your team. */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, Clock, Code2, Copy, ExternalLink, ListChecks, MapPin, MessageCircle, Plus, Trash2, Users, Video } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { Empty, Field, Notice, Page, SWATCHES, Seg, Title, Toggle, api, ghost, input, primary, small, useCalMeta, useConfirm, type BookingType, type Meta, type Question } from "./shared";

const pageUrl = (slug: string) => `${typeof window === "undefined" ? "" : window.location.origin}/b/${slug}`;

export function BookingPages() {
  const { meta } = useCalMeta();
  const [types, setTypes] = useState<BookingType[] | null>(null);
  const [edit, setEdit] = useState<BookingType | "new" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState("");
  const [embed, setEmbed] = useState<BookingType | null>(null);
  const load = useCallback(() => { void api<{ types: BookingType[] }>("/api/cal/booking").then((r) => r.ok && setTypes(r.data.types)); }, []);
  useEffect(load, [load]);
  usePhoneAction({ label: "New booking page", icon: Plus, onClick: () => setEdit("new") });

  async function copy(t: BookingType) {
    try { await navigator.clipboard.writeText(pageUrl(t.slug)); setCopied(t.id); setTimeout(() => setCopied(""), 1800); } catch { setMsg({ ok: false, text: "Couldn't copy: press and hold the link instead" }); }
  }
  async function toggle(t: BookingType) {
    const r = await api(`/api/cal/booking/${t.id}`, { method: "PATCH", body: JSON.stringify({ active: !t.active }) });
    setMsg(r.ok ? { ok: true, text: t.active ? "Page switched off: customers can't book" : "Page is live again" } : { ok: false, text: r.data.error ?? "Couldn't save" });
    load();
  }
  const hostNames = (t: BookingType) => t.hosts.map((h) => meta?.people.find((p) => p.id === h)?.name).filter(Boolean).join(", ");

  return (
    <Page>
      <Title title="Booking pages" eyebrow="Customers pick a free time; it lands on your calendar"
        actions={<button type="button" data-phone-action onClick={() => setEdit("new")} className={`${small} bg-indigo-600 text-white`}><Plus className="w-4 h-4" /> New page</button>} />
      {!types || !meta ? <div className="phone-card h-40 animate-pulse" /> : !types.length ? (
        <Empty icon={CalendarClock} title="No booking pages yet" text="Make one for a free consultation, a site visit or a demo, then share its link on WhatsApp, your website or Instagram.">
          <button type="button" onClick={() => setEdit("new")} className={`${small} bg-indigo-600 text-white`}><Plus className="w-4 h-4" /> Make a booking page</button>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {types.map((t) => (
            <li key={t.id} className={`phone-card overflow-hidden transition-opacity ${t.active ? "" : "opacity-70"}`}>
              <div className="flex items-start gap-3 p-4">
                <span className="mt-1 h-10 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[16px] font-bold">{t.name}</p>
                    {!t.active && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Off</span>}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{t.duration} min</span>
                    {t.link && <span className="inline-flex items-center gap-1"><Video className="w-3.5 h-3.5" />Video call</span>}
                    {t.location && <span className="inline-flex items-center gap-1 truncate"><MapPin className="w-3.5 h-3.5" />{t.location}</span>}
                    {t.hosts.length > 1 && <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{hostNames(t)}</span>}
                  </p>
                  <button type="button" onClick={() => copy(t)} className="mt-2 flex max-w-full items-center gap-1.5 truncate rounded-xl bg-muted px-3 py-1.5 text-left font-mono text-[12px]">
                    {copied === t.id ? <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}<span className="truncate">{pageUrl(t.slug).replace(/^https?:\/\//, "")}</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 border-t border-border/60 text-[13px] font-semibold">
                <a href={`https://wa.me/?text=${encodeURIComponent(`Pick a time that suits you for a ${t.name.toLowerCase()}: ${pageUrl(t.slug)}`)}`} target="_blank" rel="noopener noreferrer" className="m-press flex h-11 items-center justify-center gap-1.5 text-emerald-700 dark:text-emerald-400"><MessageCircle className="w-4 h-4" /> Share</a>
                <a href={`/b/${t.slug}`} target="_blank" rel="noopener noreferrer" className="m-press flex h-11 items-center justify-center gap-1.5 border-l border-border/60"><ExternalLink className="w-4 h-4" /> Open</a>
                <button type="button" onClick={() => setEmbed(t)} className="m-press flex h-11 items-center justify-center gap-1.5 border-l border-border/60"><Code2 className="w-4 h-4" /> Website</button>
                {t.canEdit ? <button type="button" onClick={() => setEdit(t)} className="m-press flex h-11 items-center justify-center gap-1.5 border-l border-border/60 text-indigo-600 dark:text-indigo-400">Edit</button> : <span className="flex h-11 items-center justify-center border-l border-border/60 text-muted-foreground">You host</span>}
              </div>
              {t.canEdit && <div className="border-t border-border/60"><Toggle on={t.active} onChange={() => toggle(t)} label="Taking bookings" /></div>}
            </li>
          ))}
        </ul>
      )}
      <p className="px-1 text-[13px] text-muted-foreground">Only times inside <Link href="/calendar/settings" className="font-semibold text-indigo-600 dark:text-indigo-400">working hours</Link> are offered, and never when you&apos;re already busy, on leave or on a holiday.</p>
      {embed && <WebsiteCode t={embed} onClose={() => setEmbed(null)} />}
      {edit && meta && <EditType meta={meta} t={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={(text) => { setEdit(null); setMsg({ ok: true, text }); load(); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

const DURATIONS = [15, 20, 30, 45, 60, 90, 120];
const NOTICE: [number, string][] = [[0, "Any time"], [60, "1 hour ahead"], [240, "4 hours ahead"], [1440, "1 day ahead"], [2880, "2 days ahead"]];
const GUEST_REMIND: [number | null, string][] = [[null, "No reminder"], [60, "1 hour before"], [180, "3 hours before"], [1440, "1 day before"], [2880, "2 days before"]];

/** The code that puts a booking page inside the business's website */
function WebsiteCode({ t, onClose }: { t: BookingType; onClose: () => void }) {
  const code = `<div data-dbs-booking="${t.slug}"></div>\n<script src="${window.location.origin}/book.js" async></script>`;
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { box.current?.select(); }
  }
  return (
    <PhoneSheet title="Add to your website" onClose={onClose}>
      <div className="space-y-4 pb-3">
        <p className="text-[15px]">Paste this where customers should book. In WordPress, add a <b>Custom HTML</b> block.</p>
        <textarea ref={box} readOnly value={code} onFocus={(e) => e.target.select()} aria-label="Website code" className={`${input} h-32 py-3 font-mono text-[12px] md:text-[12px]`} />
        <button type="button" onClick={copy} className={`${primary} w-full`}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? "Copied" : "Copy code"}</button>
        <p className="text-[13px] text-muted-foreground">Bookings made there keep the visitor&apos;s campaign, so the lead shows which ad they came from.</p>
      </div>
    </PhoneSheet>
  );
}

const KINDS: [Question["kind"], string][] = [["text", "Short answer"], ["long", "Long answer"], ["choice", "Pick one"]];
type Draft = Question & { raw: string }; // raw = the choices as typed, one per line

function Questions({ list, onChange }: { list: Draft[]; onChange: (l: Draft[]) => void }) {
  const put = (i: number, v: Partial<Draft>) => onChange(list.map((q, k) => (k === i ? { ...q, ...v } : q)));
  return (
    <section className="space-y-3">
      <p className="m-group-label">Your questions</p>
      {list.map((q, i) => (
        <div key={q.id} className="phone-card space-y-3 p-3.5">
          <div className="flex gap-2">
            <input className={input} value={q.label} onChange={(e) => put(i, { label: e.target.value })} placeholder="e.g. What's your budget?" maxLength={200} aria-label={`Question ${i + 1}`} />
            <button type="button" aria-label="Remove question" onClick={() => onChange(list.filter((_, k) => k !== i))} className="m-press grid size-12 shrink-0 place-items-center rounded-2xl text-red-600"><Trash2 className="w-4 h-4" /></button>
          </div>
          <Seg label="Kind of answer" value={q.kind} onChange={(kind) => put(i, { kind })} items={KINDS.map(([id, label]) => ({ id, label }))} />
          {q.kind === "choice" && <textarea className={`${input} h-24 py-3`} value={q.raw} onChange={(e) => put(i, { raw: e.target.value })} placeholder={"One choice per line\nUnder ₹50,000\nOver ₹50,000"} aria-label="Choices" />}
          <Toggle on={q.required} onChange={(required) => put(i, { required })} label="Must be answered" />
        </div>
      ))}
      {list.length < 8 && <button type="button" onClick={() => onChange([...list, { id: `new${Date.now()}`, label: "", kind: "text", options: [], required: false, raw: "" }])} className={`${ghost} w-full`}><ListChecks className="w-4 h-4" /> Add a question</button>}
    </section>
  );
}

function EditType({ meta, t, onClose, onDone }: { meta: Meta; t: BookingType | null; onClose: () => void; onDone: (text: string) => void }) {
  const { confirm, dialog } = useConfirm();
  const [f, setF] = useState({
    name: t?.name ?? "", slug: t?.slug ?? "", description: t?.description ?? "", duration: t?.duration ?? 30, location: t?.location ?? "", link: t?.link ?? "",
    hosts: t?.hosts ?? [meta.me.id], minNoticeMins: t?.minNoticeMins ?? 240, maxDays: t?.maxDays ?? 30, buffer: t?.buffer ?? 0, step: t?.step ?? 30,
    askPhone: t?.askPhone ?? true, makeLead: t?.makeLead ?? true, guestRemindMins: t ? t.guestRemindMins : 1440, color: t?.color ?? SWATCHES[0],
  });
  const [questions, setQuestions] = useState<Draft[]>(() => (t?.questions ?? []).map((q) => ({ ...q, raw: q.options.join("\n") })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const asked = questions.filter((q) => q.label.trim()).map(({ raw, ...q }) => ({ ...q, options: q.kind === "choice" ? raw.split("\n").map((o) => o.trim()).filter(Boolean) : [] }));
    const short = asked.find((q) => q.kind === "choice" && new Set(q.options).size < 2);
    if (short) { setErr(`Give “${short.label}” at least two choices`); return; }
    setBusy(true); setErr("");
    const r = await api(t ? `/api/cal/booking/${t.id}` : "/api/cal/booking", { method: t ? "PATCH" : "POST", body: JSON.stringify({ ...f, questions: asked, step: Math.min(f.step, f.duration) }) });
    setBusy(false);
    if (r.ok) onDone(t ? "Booking page saved" : "Booking page ready: copy its link to share"); else setErr(r.data.error ?? "Couldn't save");
  }
  async function remove() {
    if (!t || !(await confirm({ title: `Delete “${t.name}”?`, body: "Its link stops working. Meetings already booked stay on the calendar.", action: "Delete", danger: true }))) return;
    const r = await api(`/api/cal/booking/${t.id}`, { method: "DELETE" });
    if (r.ok) onDone("Booking page deleted"); else setErr(r.data.error ?? "Couldn't delete");
  }

  return (
    <PhoneSheet title={t ? "Edit booking page" : "New booking page"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4 pb-3">
        <Field label="Name"><input autoFocus={!t} className={input} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Free consultation" maxLength={100} required /></Field>
        <Field label="Web address" hint={t ? "Changing it stops the old link working" : "Made from the name if left empty"}>
          <div className="flex h-12 items-center rounded-2xl border border-border/70 bg-card pl-4 text-[15px] focus-within:ring-2 focus-within:ring-indigo-500">
            <span className="shrink-0 text-muted-foreground">/b/</span>
            <input className="h-full min-w-0 flex-1 rounded-r-2xl bg-transparent pr-4 outline-none" value={f.slug} onChange={(e) => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} placeholder="free-consultation" maxLength={60} aria-label="Web address" />
          </div>
        </Field>
        <Field label="What happens in it (shown to customers)"><textarea className={`${input} h-20 py-3`} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} placeholder="We'll understand what you need and suggest the right plan." /></Field>

        <section className="space-y-2">
          <p className="m-group-label">How long</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How long">
            {DURATIONS.map((d) => <button key={d} type="button" role="radio" aria-checked={f.duration === d} onClick={() => set("duration", d)} className={`m-press h-10 rounded-full px-4 text-sm font-semibold ${f.duration === d ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/70 bg-card"}`}>{d < 60 ? `${d} min` : `${d / 60} h`}</button>)}
          </div>
        </section>

        <section className="space-y-3">
          <p className="m-group-label">Where</p>
          <input className={input} value={f.location} onChange={(e) => set("location", e.target.value)} placeholder="Office address, “Phone call” or leave empty" maxLength={300} aria-label="Location" />
          <input className={input} value={f.link} onChange={(e) => set("link", e.target.value)} placeholder="Video call link (sent after booking)" inputMode="url" maxLength={500} aria-label="Video call link" />
        </section>

        {meta.role === "manager" && meta.people.length > 1 && (
          <section className="space-y-2">
            <p className="m-group-label">Who takes these meetings</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Hosts">
              {meta.people.map((p) => {
                const on = f.hosts.includes(p.id);
                return <button key={p.id} type="button" role="checkbox" aria-checked={on} onClick={() => set("hosts", on ? f.hosts.filter((h) => h !== p.id) : [...f.hosts, p.id])} className={`m-press inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${on ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/60 bg-card"}`}>{on && <Check className="w-3.5 h-3.5" strokeWidth={3} />}{p.id === meta.me.id ? "You" : p.name}</button>;
              })}
            </div>
            {f.hosts.length > 1 && <p className="px-1 text-xs text-muted-foreground">A time shows when any of them is free; bookings go to whoever has fewest coming up.</p>}
          </section>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Book at least"><select className={input} value={f.minNoticeMins} onChange={(e) => set("minNoticeMins", Number(e.target.value))}>{NOTICE.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></Field>
          <Field label="Up to"><select className={input} value={f.maxDays} onChange={(e) => set("maxDays", Number(e.target.value))}>{[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days ahead</option>)}</select></Field>
          <Field label="Gap between meetings"><select className={input} value={f.buffer} onChange={(e) => set("buffer", Number(e.target.value))}>{[0, 5, 10, 15, 30, 60].map((d) => <option key={d} value={d}>{d ? `${d} min` : "None"}</option>)}</select></Field>
          <Field label="Start times every"><select className={input} value={f.step} onChange={(e) => set("step", Number(e.target.value))}>{[15, 30, 60].map((d) => <option key={d} value={d}>{d} min</option>)}</select></Field>
        </div>

        <Field label="Reminder email to the customer" hint={meta.mail ? "With a link to change or cancel. Applies to new bookings." : "Needs email: an admin can set it up in Settings"}>
          <select className={input} value={f.guestRemindMins ?? ""} onChange={(e) => set("guestRemindMins", e.target.value ? Number(e.target.value) : null)}>{GUEST_REMIND.map(([m, l]) => <option key={l} value={m ?? ""}>{l}</option>)}</select>
        </Field>

        <Questions list={questions} onChange={setQuestions} />

        <div className="m-list">
          <Toggle on={f.askPhone} onChange={(v) => set("askPhone", v)} label="Ask for their phone number" />
          <Toggle on={f.makeLead} onChange={(v) => set("makeLead", v)} label="Add them as a CRM lead" hint="Each booking becomes (or joins) a lead in the pipeline" />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 px-1" role="radiogroup" aria-label="Colour">
          {SWATCHES.map((c) => <button key={c} type="button" role="radio" aria-checked={f.color === c} aria-label={`Colour ${c}`} onClick={() => set("color", c)} className={`m-press size-8 rounded-full ring-offset-2 ring-offset-background ${f.color === c ? "ring-2" : ""}`} style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }} />)}
        </div>

        {err && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">{err}</p>}
        <button type="submit" disabled={busy} className={`${primary} w-full`}>{busy ? "Saving…" : t ? "Save" : "Make the page"}</button>
        {t && <button type="button" onClick={remove} className={`${ghost} w-full text-red-600`}><Trash2 className="w-4 h-4" /> Delete page</button>}
      </form>
      {dialog}
    </PhoneSheet>
  );
}
