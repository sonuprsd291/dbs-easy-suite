"use client";

import { useEffect, useState } from "react";
import { AccountSelect, NoAccess, Page, PageHead, Toast, api, btnPrimary, card, field, isMoney, useAcMeta, type Msg } from "./shared";

export function AccountsSettings() {
  const { meta, refresh } = useAcMeta();
  const [f, setF] = useState<{ startDate: string; lockDate: string; depositAccountId: string } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { if (meta && !f) setF(meta.settings); }, [meta, f]);
  if (meta && meta.role !== "accountant") return <NoAccess />;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await api("/api/accounts/settings", { method: "PUT", body: JSON.stringify(f) });
    if (r.ok) { refresh(); setMsg({ ok: true, text: "Saved" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
  }
  return (
    <Page>
      <PageHead title="Transaction locking" sub="Close filed periods so nothing in them changes, plus when the books start and where invoice payments land." />
      {!f || !meta ? <div className="skeleton h-64 rounded-2xl" /> : (
        <form onSubmit={save} className={`${card} p-4 md:p-6 space-y-5 max-w-2xl`}>
          <label className="block space-y-1"><span className="text-sm font-medium">Books start on</span>
            <input type="date" className={field + " sm:w-56"} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
            <span className="block text-xs text-muted-foreground">Opening balances (bank, cash, loans, capital…) are entered on this date. Set them on each account in the Chart of accounts.</span></label>
          <label className="block space-y-1"><span className="text-sm font-medium">Invoice payments go into</span>
            <AccountSelect accounts={meta.accounts} value={f.depositAccountId} onChange={(v) => setF({ ...f, depositAccountId: v })} filter={(a) => a.sub === "bank" || a.sub === "cash"} placeholder="The main bank account" className="sm:w-80" ariaLabel="Invoice payments go into" />
            <span className="block text-xs text-muted-foreground">Payments marked Cash go to cash. A different account can be picked on each payment.</span></label>
          <label className="block space-y-1"><span className="text-sm font-medium">Books closed up to</span>
            <input type="date" className={field + " sm:w-56"} value={f.lockDate} onChange={(e) => setF({ ...f, lockDate: e.target.value })} />
            <span className="block text-xs text-muted-foreground">Once a period is filed, lock it: nothing dated on or before this can be added, changed or removed in Accounts. Leave empty to keep everything open.</span></label>
          <button className={btnPrimary}>Save settings</button>
        </form>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
