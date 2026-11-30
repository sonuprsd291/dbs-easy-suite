"use client";

import { useEffect, useState } from "react";
import { Loader2, Moon } from "lucide-react";
import { DAYS, DEFAULT_HOURS, DEFAULT_MESSAGE, type Hours } from "@/lib/ooo-hours";
import { SelectField } from "@/components/ui/select-field";

const field = "rounded-lg border bg-background px-2.5 py-1.5 text-sm";
const NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];

/** Settings → WhatsApp: working hours and the auto-reply sent to messages that arrive outside them. */
export function WhatsAppOfficeHoursCard() {
  const [on, setOn] = useState(false);
  const [tz, setTz] = useState("Asia/Kolkata");
  const [hours, setHours] = useState<Hours>(DEFAULT_HOURS);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [cool, setCool] = useState("12");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((s: Record<string, string> | null) => {
      if (s) {
        setOn(s["ooo.enabled"] === "1");
        setTz(s["ooo.tz"] || s["game.tz"] || "Asia/Kolkata");
        try { const h = JSON.parse(s["ooo.hours"] || ""); setHours({ ...DEFAULT_HOURS, ...h }); } catch { /* defaults */ }
        if (s["ooo.message"]) setMessage(s["ooo.message"]);
        if (s["ooo.cooldownHours"]) setCool(s["ooo.cooldownHours"]);
      }
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  // A main on/off switch saves straight away; the rest of the card waits for Save
  async function saveNow(patch: Record<string, string>, undo: () => void, okText: string) {
    setNote(null);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    if (r?.ok) setNote({ ok: true, text: okText }); else { undo(); setNote({ ok: false, text: "Could not save. Try again." }); }
  }
  async function save() {
    setBusy(true); setNote(null);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ "ooo.enabled": on ? "1" : "0", "ooo.tz": tz, "ooo.hours": JSON.stringify(hours), "ooo.message": message, "ooo.cooldownHours": cool || "12" }) }).catch(() => null);
    setBusy(false);
    setNote(r?.ok ? { ok: true, text: on ? "Saved. Messages outside these hours now get the auto-reply." : "Saved. The auto-reply is off." } : { ok: false, text: "Could not save. Try again." });
  }
  const setDay = (d: (typeof DAYS)[number], v: { open: string; close: string } | null) => setHours((h) => ({ ...h, [d]: v }));

  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <Moon className="w-5 h-5 text-indigo-500 mt-0.5 shrink-0" />
        <div className="mr-auto">
          <h2 className="text-base font-semibold">Out-of-office reply</h2>
          <p className="text-sm text-muted-foreground mt-0.5">When someone messages you outside working hours, they get one automatic WhatsApp reply. Your team still sees the message and can answer later.</p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm shrink-0"><input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => { const v = e.target.checked; setOn(v); void saveNow({ "ooo.enabled": v ? "1" : "0" }, () => setOn(!v), v ? "Out-of-office reply on." : "Out-of-office reply off."); }} /> On</label>
      </div>

      {!loaded ? <div className="skeleton h-24 rounded" /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Timezone</span>
            <SelectField className={field} value={tz} onChange={(e) => setTz(e.target.value)}>{[...new Set([tz, ...ZONES])].map((z) => <option key={z}>{z}</option>)}</SelectField>
          </div>
          <ul className="space-y-1.5">
            {DAYS.map((d) => {
              const h = hours[d];
              return (
                <li key={d} className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="inline-flex items-center gap-2 w-28"><input type="checkbox" role="switch" className="switch" checked={!!h} onChange={(e) => setDay(d, e.target.checked ? { open: "10:00", close: "19:00" } : null)} />{NAMES[d]}</label>
                  {h ? (<>
                    <input type="time" aria-label={`${NAMES[d]} opens`} className={field} value={h.open} onChange={(e) => setDay(d, { ...h, open: e.target.value })} />
                    <span className="text-muted-foreground">to</span>
                    <input type="time" aria-label={`${NAMES[d]} closes`} className={field} value={h.close} onChange={(e) => setDay(d, { ...h, close: e.target.value })} />
                  </>) : <span className="text-muted-foreground">Closed all day</span>}
                </li>
              );
            })}
          </ul>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="ooo-msg">Auto-reply message</label>
            <textarea id="ooo-msg" rows={3} maxLength={1000} className={field + " w-full resize-y"} value={message} onChange={(e) => setMessage(e.target.value)} />
            <p className="text-xs text-muted-foreground">{"{{name}}"} is their first name, {"{{opens}}"} becomes for example “tomorrow at 10 am”.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Reply to the same chat at most once every</span>
            <input type="number" min={1} max={168} className={field + " w-20"} value={cool} onChange={(e) => setCool(e.target.value)} aria-label="Hours between replies" />
            <span className="text-muted-foreground">hours</span>
          </div>
          <div className="save-bar flex items-center gap-3">
            <button onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save</button>
            {note && <p role={note.ok ? "status" : "alert"} className={`text-sm ${note.ok ? "text-green-600" : "text-red-500"}`}>{note.text}</p>}
          </div>
        </>
      )}
    </div>
  );
}
