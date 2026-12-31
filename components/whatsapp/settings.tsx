"use client";

/** WhatsApp marketing settings: quiet hours and how often one person hears from you. */
import { useEffect, useState } from "react";
import { api, Field, input, Notice, Page, primary, Title, Toggle } from "@/components/marketing/shared";
import { NotConnected } from "./shared";

type S = { quiet: boolean; quietFrom: string; quietTo: string; maxPerWeek: number; rates: { marketing: number; utility: number; service: number } };

export function WaSettingsPage() {
  const [s, setS] = useState<S | null>(null);
  const [info, setInfo] = useState({ connected: true, stopWorks: true });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void api<{ settings: S; connected: boolean; stopWorks: boolean }>("/api/wa/settings").then((r) => { if (r.ok) { setS(r.data.settings); setInfo(r.data); } }); }, []);
  async function save() {
    const r = await api<{ settings: S }>("/api/wa/settings", { method: "PUT", body: JSON.stringify(s) });
    if (r.ok) setS(r.data.settings);
    setMsg(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }
  if (!s) return <Page><div className="phone-card h-48 animate-pulse" /></Page>;
  return (
    <Page>
      <Title title="WhatsApp settings" eyebrow="WhatsApp marketing" />
      {!info.connected && <NotConnected />}
      {!info.stopWorks && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">STOP replies are switched off in the CRM&apos;s WhatsApp auto-replies, so customers can&apos;t opt out by replying. An admin should switch them on before you send offers.</p>}
      <div className="phone-card divide-y">
        <Toggle on={s.quiet} onChange={(quiet) => setS({ ...s, quiet })} label="Quiet hours" hint="Broadcasts and automated messages wait until quiet hours end, then carry on by themselves. Indian time." />
        {s.quiet && (
          <div className="grid grid-cols-2 gap-3 p-4">
            <Field label="From"><input type="time" value={s.quietFrom} onChange={(e) => setS({ ...s, quietFrom: e.target.value })} className={input} /></Field>
            <Field label="Until"><input type="time" value={s.quietTo} onChange={(e) => setS({ ...s, quietTo: e.target.value })} className={input} /></Field>
          </div>
        )}
      </div>
      <div className="phone-card p-4">
        <Field label="Most broadcasts one person gets in 7 days" hint="Anyone who reached it is left out. Set 0 for no limit. Automated messages don't count."><input type="number" min={0} max={50} inputMode="numeric" value={s.maxPerWeek} onChange={(e) => setS({ ...s, maxPerWeek: Number(e.target.value) })} className={`${input} max-w-32`} /></Field>
      </div>
      <div className="phone-card space-y-3 p-4">
        <p className="font-semibold">What Meta charges per message (₹, before GST)</p>
        <div className="grid grid-cols-3 gap-3">
          {(["marketing", "utility", "service"] as const).map((k) => <Field key={k} label={{ marketing: "Marketing", utility: "Utility", service: "Plain reply" }[k]}><input type="number" min={0} step="0.0001" inputMode="decimal" value={s.rates[k]} onChange={(e) => setS({ ...s, rates: { ...s.rates, [k]: e.target.value as unknown as number } })} className={input} /></Field>)}
        </div>
        <p className="text-xs text-muted-foreground">Used to estimate costs for Indian numbers, from the messages Meta says it charged for. A change applies to messages from now on. Check them against <a href="https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing" target="_blank" rel="noreferrer" className="font-semibold text-indigo-600">Meta&apos;s prices</a>.</p>
      </div>
      <button type="button" onClick={save} className={`${primary} w-full`}>Save</button>
      <p className="text-xs text-muted-foreground">Replies in the CRM inbox aren&apos;t affected. Admins choose who can use this app in Settings → Team.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
