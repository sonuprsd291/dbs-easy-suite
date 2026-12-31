"use client";

/** Email settings: the footer every marketing email carries, and open/click tracking */
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, Field, input, Notice, Page, primary, Title, Toggle } from "./shared";

type S = { footer: string; address: string; trackOpens: boolean; trackClicks: boolean; newLeads: boolean; maxPerWeek: number };

export function EmailSettingsPage() {
  const [s, setS] = useState<S | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void api<{ settings: S }>("/api/email/settings").then((r) => r.ok && setS(r.data.settings)); }, []);
  async function save() {
    const r = await api("/api/email/settings", { method: "PUT", body: JSON.stringify(s) });
    setMsg(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }
  if (!s) return <Page><div className="phone-card h-48 animate-pulse" /></Page>;
  return (
    <Page>
      <Title title="Email settings" eyebrow="Email" />
      <div className="phone-card space-y-4 p-4">
        <h2 className="font-semibold">Footer of campaigns and automated emails</h2>
        <Field label="Footer text" hint="Why they're getting it, e.g. You're receiving this because you're a customer of…"><textarea value={s.footer} onChange={(e) => setS({ ...s, footer: e.target.value })} rows={3} className={`${input} h-auto py-2`} /></Field>
        <Field label="Business address" hint="Email services expect a postal address in marketing emails"><input value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} placeholder="Shop 12, MG Road, Pune 411001" className={input} /></Field>
        <p className="text-xs text-muted-foreground">An Unsubscribe link is always added. Replies from the Inbox don&apos;t get this footer.</p>
      </div>
      <div className="phone-card divide-y">
        <Toggle on={s.trackOpens} onChange={(v) => setS({ ...s, trackOpens: v })} label="Count opens and read receipts" hint="Adds a tiny invisible picture to marketing emails and inbox replies, so you see when they were opened (approximate: some mail apps load pictures on their own)" />
        <Toggle on={s.trackClicks} onChange={(v) => setS({ ...s, trackClicks: v })} label="Count link clicks" hint="Links pass through this app on their way" />
      </div>
      <div className="phone-card p-4">
        <Field label="Most campaign emails one person gets in 7 days" hint="Anyone over the limit is left out of the next campaign. Automated emails and replies don't count.">
          <select value={s.maxPerWeek} onChange={(e) => setS({ ...s, maxPerWeek: Number(e.target.value) })} className={input}>
            <option value={0}>No limit</option>{[...new Set([1, 2, 3, 4, 5, 7, s.maxPerWeek])].filter(Boolean).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      </div>
      <button type="button" onClick={save} className={`${primary} w-full`}>Save</button>
      <div className="phone-card space-y-1 p-4 text-sm">
        <Link href="/email/mailboxes" className="block font-semibold text-indigo-600">Mailboxes</Link>
        <Link href="/email/lists/unsubscribed" className="block font-semibold text-indigo-600">Do-not-email list</Link>
        <p className="pt-1 text-xs text-muted-foreground">Who can use Email, and as manager or inbox member: Settings → Team.</p>
      </div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
