"use client";

import { useEffect, useState } from "react";
import { Copy, Link2, X } from "lucide-react";
import { api, btnGhost, btnPrimary, card, field, useConfirm } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Link = { token: string; party: string; createdAt: string; lastSeenAt: string | null };

/** Client portal links: each client gets one secret link showing their orders, packing and dispatches */
export function PortalLinks({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const [d, setD] = useState<{ links: Link[]; clients: string[] } | null>(null);
  const [party, setParty] = useState("");
  const { confirm, dialog } = useConfirm();
  const load = () => api<{ links: Link[]; clients: string[] }>("/api/bottling/portal").then((r) => r.ok && setD(r.data));
  useEffect(() => { void load(); }, []);
  const url = (t: string) => `${location.origin}/p/${t}`;
  async function copy(t: string) {
    try { await navigator.clipboard.writeText(url(t)); onMsg({ ok: true, text: "Link copied: send it to the client" }); } catch { onMsg({ ok: false, text: url(t) }); }
  }
  async function make() {
    const r = await api<{ link: Link }>("/api/bottling/portal", { method: "POST", body: JSON.stringify({ party }) });
    if (!r.ok) { onMsg({ ok: false, text: r.data.error ?? "Couldn't make the link" }); return; }
    setParty(""); await load(); void copy(r.data.link.token);
  }
  async function off(l: Link) {
    if (!(await confirm({ title: `Turn off ${l.party}'s link?`, body: "The link stops working at once. You can make a new one later.", action: "Turn off", danger: true }))) return;
    const r = await api(`/api/bottling/portal?token=${encodeURIComponent(l.token)}`, { method: "DELETE" });
    onMsg(r.ok ? { ok: true, text: "Link turned off" } : { ok: false, text: r.data.error ?? "Couldn't turn it off" }); void load();
  }
  if (!d) return <div className="skeleton h-24 rounded-2xl" />;
  const free = d.clients.filter((c) => !d.links.some((l) => l.party.toLowerCase() === c.toLowerCase()));
  return (
    <section className={`${card} p-4 space-y-3`}>
      <div><h2 className="font-semibold flex items-center gap-1.5"><Link2 className="w-4 h-4" /> Client portal</h2>
        <p className="text-sm text-muted-foreground">A private link for each client: their orders, how much is packed, their dispatches and their material you hold. No prices, nothing about other clients. Anyone with the link can see it.</p></div>
      <div className="flex flex-wrap gap-2 items-center">
        <SelectField aria-label="Client" className={`${field} !w-auto`} value={party} onChange={(e) => setParty(e.target.value)}><option value="">Choose a client…</option>{free.map((c) => <option key={c}>{c}</option>)}</SelectField>
        <button className={btnPrimary} disabled={!party} onClick={make}>Make link</button>
      </div>
      {d.links.length > 0 && <ul className="divide-y rounded-xl border text-sm">{d.links.map((l) => (
        <li key={l.token} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <span className="font-medium mr-auto">{l.party}<span className="block text-xs font-normal text-muted-foreground">{l.lastSeenAt ? `Last opened ${new Date(l.lastSeenAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : "Not opened yet"}</span></span>
          <button className={btnGhost} onClick={() => copy(l.token)}><Copy className="w-4 h-4" /> Copy link</button>
          <a className={btnGhost} href={`/p/${l.token}`} target="_blank" rel="noreferrer">Open</a>
          <button aria-label={`Turn off ${l.party}'s link`} className="p-2 text-muted-foreground hover:text-red-600" onClick={() => off(l)}><X className="w-4 h-4" /></button>
        </li>))}</ul>}
      {dialog}
    </section>
  );
}
