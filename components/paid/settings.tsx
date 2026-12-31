"use client";

/** Ads settings: whose ads this workspace shows. One key opens one client; an agency adds one per client. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Plus } from "lucide-react";
import { Field, Notice, Page, Title, Toggle, api, ghost, input, primary, small, useConfirm } from "@/components/calendar/shared";

type Client = { id: string; client: string; url: string; own: boolean };

export function PaidSettings() {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirm, dialog } = useConfirm();
  useEffect(() => { void api<{ clients: Client[] }>("/api/paid/connection").then((r) => { if (r.ok) setClients(r.data.clients); else { setClients([]); setMsg({ ok: false, text: r.data.error ?? "Couldn't load" }); } }); }, []);

  async function remove(c: Client) {
    if (!(await confirm({ title: `Remove ${c.client}?`, body: "Their ads stop showing here. The ads keep running.", action: "Remove", danger: true }))) return;
    const r = await api<{ clients: Client[] }>(`/api/paid/connection?client=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    if (r.ok) { setClients(r.data.clients); setMsg({ ok: true, text: "Removed" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't remove" });
  }

  return (
    <Page>
      <Link href="/crm/paid" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"><ChevronLeft className="w-4 h-4" />Ads</Link>
      <Title title="Ads settings" />
      {!clients ? <div className="phone-card h-64 animate-pulse" /> : (
        <>
          {clients.length > 0 && (
            <div className="m-list">
              {clients.map((c) => (
                <div key={c.id} className="m-row py-2">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.client}</span><span className="block text-xs text-muted-foreground">{c.own ? "Leads from this workspace's CRM" : "Leads from their own CRM"}</span></span>
                  <button type="button" onClick={() => remove(c)} className={`${small} text-muted-foreground hover:bg-muted`}>Remove</button>
                </div>
              ))}
            </div>
          )}
          {adding || !clients.length
            ? <Connect first={!clients.length} url={clients[0]?.url ?? ""} onCancel={() => setAdding(false)} onDone={(list, name) => { setClients(list); setAdding(false); setMsg({ ok: true, text: `${name} connected` }); }} />
            : <button type="button" onClick={() => setAdding(true)} className={ghost}><Plus className="w-4 h-4" />Add a client or replace a key</button>}
        </>
      )}
      {dialog}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function Connect({ first, url: known, onDone, onCancel }: { first: boolean; url: string; onDone: (list: Client[], name: string) => void; onCancel: () => void }) {
  const [url, setUrl] = useState(known);
  const [key, setKey] = useState("");
  const [own, setOwn] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await api<{ clients: Client[]; added: string }>("/api/paid/connection", { method: "PUT", body: JSON.stringify({ url, key, own }) });
    setBusy(false);
    if (r.ok) onDone(r.data.clients, r.data.added); else setError(r.data.error ?? "Couldn't connect");
  }
  return (
    <form onSubmit={connect} className="phone-card space-y-4 p-5">
      <div>
        <p className="font-semibold">Connect the Marketing Hub</p>
        <p className="mt-0.5 text-sm text-muted-foreground">Your agency makes the key in the Hub, under the client&apos;s Leads &amp; listings.</p>
      </div>
      <Field label="Hub address"><input className={input} required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoCapitalize="none" autoCorrect="off" /></Field>
      <Field label="Ads key"><input className={input} required type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="dbs_ads_…" /></Field>
      <Toggle on={own} onChange={setOwn} label="These are this business's own ads" hint="On: leads and sales are counted from this CRM. Off: from the client's CRM, through the Hub." />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !url.trim() || !key.trim()} className={primary}>{busy ? "Checking…" : "Connect"}</button>
        {!first && <button type="button" onClick={onCancel} className={ghost}>Cancel</button>}
      </div>
    </form>
  );
}
