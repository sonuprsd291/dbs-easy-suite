"use client";

/** Who agreed to WhatsApp offers and who said stop, with when and how: the record WhatsApp can ask a business for. */
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, UserCheck } from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, Empty, Field, fullTime, ghost, input, Notice, Page, primary, Seg, Title } from "@/components/marketing/shared";
import { phone } from "./shared";

type Row = { waId: string; name: string | null; status: "in" | "out"; source: string | null; note: string | null; at: string | null; by: string | null };
type Data = { rows: Row[]; total: number; counts: { in: number; out: number } };
const HOW: Record<string, string> = { reply: "Replied on WhatsApp", chat: "Set in the chat", team: "Added by the team", import: "From a pasted list", whatsapp: "Used WhatsApp's own button" };

export function WaOptIns() {
  const [status, setStatus] = useState<"in" | "out">("in");
  const [q, setQ] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [add, setAdd] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<Data>(`/api/wa/consent?status=${status}&q=${encodeURIComponent(q)}`).then((r) => r.ok && setData(r.data)); }, [status, q]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  usePhoneAction({ label: "Add numbers", icon: Plus, onClick: () => setAdd(true) });
  async function flip(r: Row) {
    const out = r.status === "in";
    let note = "";
    if (!out) {
      note = window.prompt(`${r.name ?? phone(r.waId)} opted out. How did they agree to get offers again?`)?.trim() ?? "";
      if (!note) return;
    }
    const res = await api("/api/wa/consent", { method: "POST", body: JSON.stringify({ numbers: [`+${r.waId}`], status: out ? "out" : "in", note, again: true }) });
    setMsg(res.ok ? { ok: true, text: out ? "Opted out: broadcasts leave them out" : "Opted in again" } : { ok: false, text: res.data.error ?? "Couldn't save" });
    load();
  }
  return (
    <Page wide>
      <Title title="Opt-ins" eyebrow="WhatsApp marketing" actions={<button type="button" onClick={() => setAdd(true)} className={`max-md:hidden ${primary}`}><Plus className="w-4 h-4" /> Add numbers</button>} />
      <p className="text-sm text-muted-foreground">Who agreed to get offers on WhatsApp, and who said stop. A customer who replies STOP is added by itself, and START brings them back.</p>
      <ChipRow label="Show" value={status} onChange={(v) => setStatus(v as "in" | "out")} items={[{ id: "in", label: `Opted in${data ? ` (${data.counts.in.toLocaleString("en-IN")})` : ""}` }, { id: "out", label: `Opted out${data ? ` (${data.counts.out.toLocaleString("en-IN")})` : ""}` }]} />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or number" aria-label="Search name or number" className={input} />
      {!data ? <div className="phone-card h-40 animate-pulse" /> : !data.rows.length ? (
        q ? <p className="py-6 text-center text-sm text-muted-foreground">No one found.</p>
          : status === "in" ? <Empty icon={UserCheck} title="No opt-ins recorded yet" text="Add the customers who agreed, with how they agreed, for example a tick box on your enquiry form."><button type="button" onClick={() => setAdd(true)} className={primary}><Plus className="w-4 h-4" /> Add numbers</button></Empty>
            : <Empty icon={UserCheck} title="No one has opted out" />
      ) : (
        <ul className="phone-card divide-y">
          {data.rows.map((r) => (
            <li key={r.waId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name || phone(r.waId)}{r.name && <span className="font-normal text-muted-foreground"> {phone(r.waId)}</span>}</span>
                <span className="block text-xs text-muted-foreground">{r.source ? HOW[r.source] ?? r.source : "Before records were kept"}{r.note ? `: ${r.note}` : ""}{r.by ? ` · ${r.by}` : ""}{r.at ? ` · ${fullTime(r.at)}` : ""}</span>
              </span>
              <button type="button" onClick={() => flip(r)} className={ghost}>{r.status === "in" ? "Opt out" : "Opt in"}</button>
            </li>
          ))}
          {data.total > data.rows.length && <li className="px-4 py-2.5 text-center text-xs text-muted-foreground">Showing {data.rows.length} of {data.total.toLocaleString("en-IN")}. Search to find someone.</li>}
        </ul>
      )}
      {add && <Add onClose={() => setAdd(false)} onDone={(text, ok) => { setMsg({ ok, text }); if (ok) { setAdd(false); load(); } }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function Add({ onClose, onDone }: { onClose: () => void; onDone: (text: string, ok: boolean) => void }) {
  const [status, setStatus] = useState<"in" | "out">("in");
  const [numbers, setNumbers] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const r = await api<{ saved: number; wrong: number; stopped: number }>("/api/wa/consent", { method: "POST", body: JSON.stringify({ numbers, status, note }) });
    setBusy(false);
    if (!r.ok) { onDone(r.data.error ?? "Couldn't save", false); return; }
    const { saved, wrong, stopped } = r.data;
    onDone([`${saved} saved`, wrong && `${wrong} not valid`, stopped && `${stopped} left opted out because they said stop`].filter(Boolean).join(", "), true);
  }
  return (
    <PhoneSheet title="Add numbers" onClose={onClose}>
      <div className="space-y-3">
        <Seg label="What they said" value={status} onChange={setStatus} items={[{ id: "in", label: "Agreed" }, { id: "out", label: "Said stop" }]} />
        <Field label="WhatsApp numbers" hint="One on each line, or paste a column from a sheet. Add the country code for numbers outside India."><textarea rows={5} value={numbers} onChange={(e) => setNumbers(e.target.value)} placeholder={"98765 43210\n98765 43211"} className={`${input} h-auto py-2`} /></Field>
        <Field label={status === "in" ? "How they agreed" : "Why (optional)"}><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={status === "in" ? "Ticked the box on the enquiry form" : "Asked on a call"} className={input} /></Field>
        <button type="button" onClick={save} disabled={busy || !numbers.trim() || (status === "in" && !note.trim())} className={`${primary} w-full`}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Save</button>
      </div>
    </PhoneSheet>
  );
}
