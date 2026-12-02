"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ImportBooks } from "./migrate";
import { AccountSelect, NoAccess, Page, PageHead, Toast, api, btnPrimary, card, field, isMoney, useAcMeta, type Msg } from "./shared";

const TABS = [{ id: "general", label: "Books & locking" }, { id: "import", label: "Import from other software" }] as const;

/** Accounts → Settings: when the books start, period locking, and moving books over from other software. */
export function AccountsSettings() {
  const sp = useSearchParams(), router = useRouter();
  const tab = sp.get("tab") === "import" ? "import" : "general";
  const { meta } = useAcMeta();
  if (meta && meta.role !== "accountant") return <NoAccess />;
  return (
    <Page>
      <PageHead title="Settings" sub="When the books start, locking filed periods, and bringing your books over from Tally, Zoho Books, BUSY, QuickBooks and others." />
      <div role="tablist" aria-label="Settings" className="flex gap-1 rounded-xl border p-1 w-fit max-w-full overflow-x-auto bg-card">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => router.replace(t.id === "general" ? "/accounts/settings" : "/accounts/settings?tab=import", { scroll: false })}
            className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${tab === t.id ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:bg-muted"}`}>{t.label}</button>
        ))}
      </div>
      {tab === "import" ? <ImportBooks /> : <GeneralSettings />}
    </Page>
  );
}

export function GeneralSettings() {
  const { meta, refresh } = useAcMeta();
  const [f, setF] = useState<{ startDate: string; lockDate: string; depositAccountId: string } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { if (meta && !f) setF(meta.settings); }, [meta, f]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await api("/api/accounts/settings", { method: "PUT", body: JSON.stringify(f) });
    if (r.ok) { refresh(); setMsg({ ok: true, text: "Saved" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
  }
  return (
    <>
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
    </>
  );
}
