"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import type { WaProfile } from "@/lib/wa-profile";
import { SelectField } from "@/components/ui/select-field";

const field = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const VERTICALS = ["UNDEFINED", "OTHER", "AUTO", "BEAUTY", "APPAREL", "EDU", "ENTERTAIN", "EVENT_PLAN", "FINANCE", "GROCERY", "GOVT", "HOTEL", "HEALTH", "NONPROFIT", "PROF_SERVICES", "RETAIL", "TRAVEL", "RESTAURANT", "NOT_A_BIZ"];
const qualityTone: Record<string, string> = { GREEN: "bg-green-500/15 text-green-600", YELLOW: "bg-amber-500/15 text-amber-600", RED: "bg-red-500/15 text-red-500" };
const pretty = (s: string) => (s ? s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "—");

/** Settings → WhatsApp: the connected number's details and the business profile customers see. */
export function WhatsAppProfileCard() {
  const [data, setData] = useState<WaProfile | null>(null);
  const [form, setForm] = useState<WaProfile["profile"] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const r = await fetch("/api/whatsapp/profile", { cache: "no-store" }).catch(() => null);
    const d = await r?.json().catch(() => null);
    setLoading(false);
    if (r?.ok) { setData(d); setForm(d.profile); } else { setData(null); setError(d?.error || "Could not reach WhatsApp"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!form) return;
    setSaving(true); setError(""); setNote("");
    const r = await fetch("/api/whatsapp/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setSaving(false);
    if (!r?.ok) { setError(d?.error || "Could not save"); return; }
    setNote("✓ Profile updated on WhatsApp"); setTimeout(() => setNote(""), 4000); void load();
  }

  const set = (p: Partial<WaProfile["profile"]>) => setForm((f) => (f ? { ...f, ...p } : f));
  const n = data?.number;
  const rows: [string, string][] = n ? [
    ["Phone number", n.displayPhone || "—"], ["Verified name", n.verifiedName || "—"], ["Name review", pretty(n.nameStatus)],
    ["Messaging limit", pretty(n.tier).replace("Tier ", "")], ["Platform", pretty(n.platform)], ["Account mode", pretty(n.mode)],
    ["Phone Number ID", n.id], ["Business Account ID", n.wabaId || "Not set"],
  ] : [];

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">WhatsApp number & profile</h2>
          <p className="text-sm text-muted-foreground mt-0.5">The number connected to this CRM and the business profile customers see when they open your chat.</p>
        </div>
        <button onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted shrink-0">
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Refresh
        </button>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}
      {!data && !error && <div className="skeleton h-32 rounded-lg" />}

      {n && form && (
        <>
          <div className="flex items-center gap-4">
            {form.pictureUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={form.pictureUrl} alt="" className="w-16 h-16 rounded-full object-cover border" /> : <div className="w-16 h-16 rounded-full bg-muted grid place-items-center text-xs text-muted-foreground">No photo</div>}
            <div className="min-w-0">
              <div className="font-medium truncate">{n.verifiedName || "WhatsApp number"}</div>
              <div className="text-sm text-muted-foreground">{n.displayPhone}</div>
              {n.quality && <span className={`inline-block mt-1 text-xs px-2 py-0.5 rounded-full ${qualityTone[n.quality] ?? "bg-muted text-muted-foreground"}`}>Quality: {pretty(n.quality)}</span>}
            </div>
          </div>

          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {rows.map(([k, v]) => (<div key={k} className="flex justify-between gap-3 border-b py-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium text-right break-all">{v}</dd></div>))}
          </dl>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Business profile</h3>
            <label className="block text-sm">About <span className="text-xs text-muted-foreground">({form.about.length}/139)</span>
              <input className={field} maxLength={139} value={form.about} onChange={(e) => set({ about: e.target.value })} /></label>
            <label className="block text-sm">Description <span className="text-xs text-muted-foreground">({form.description.length}/512)</span>
              <textarea className={field} rows={3} maxLength={512} value={form.description} onChange={(e) => set({ description: e.target.value })} /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm">Email<input className={field} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></label>
              <label className="block text-sm">Category
                <SelectField className={field} value={form.vertical || "UNDEFINED"} onChange={(e) => set({ vertical: e.target.value })}>
                  {VERTICALS.map((v) => <option key={v} value={v}>{pretty(v)}</option>)}
                </SelectField></label>
            </div>
            <label className="block text-sm">Address<input className={field} maxLength={256} value={form.address} onChange={(e) => set({ address: e.target.value })} /></label>
            <label className="block text-sm">Websites <span className="text-xs text-muted-foreground">(up to 2, one per line)</span>
              <textarea className={field} rows={2} value={form.websites.join("\n")} onChange={(e) => set({ websites: e.target.value.split("\n").slice(0, 2) })} /></label>
            <p className="text-xs text-muted-foreground">To change the profile photo or display name, use WhatsApp Manager in Meta Business Suite.</p>
          </div>

          <div className="flex items-center gap-3">
            <button onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">{saving ? "Saving…" : "Save profile"}</button>
            {note && <span className="text-sm text-green-600 dark:text-green-400">{note}</span>}
          </div>
        </>
      )}
    </div>
  );
}
