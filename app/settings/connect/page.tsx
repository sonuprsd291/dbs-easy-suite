"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { FacebookIcon, InstagramIcon } from "@/components/inbox/channel-icons";

type Kind = "facebook" | "whatsapp" | "google" | "microsoft" | "zoho" | "linkedin";
type Page = { id: string; name: string; igId: string | null; igUsername: string | null };
type Pixel = { id: string; name: string };
type Done = {
  kind: Kind; pageName?: string; igUsername?: string | null; pixelName?: string | null; warning?: string | null;
  displayPhone?: string | null; verifiedName?: string | null; pin?: string | null; email?: string; name?: string; products?: string[];
};

const KINDS: Kind[] = ["facebook", "whatsapp", "google", "microsoft", "zoho", "linkedin"];
const TITLE: Record<Kind, string> = {
  facebook: "Connecting Facebook & Instagram", whatsapp: "Connecting WhatsApp", google: "Connecting Google",
  microsoft: "Connecting Outlook email", zoho: "Connecting Zoho Mail", linkedin: "Connecting LinkedIn",
};
const BACK: Record<Kind, string> = {
  facebook: "/settings#social", whatsapp: "/settings#whatsapp", google: "/settings#google", microsoft: "/settings#notifications", zoho: "/settings#notifications", linkedin: "/settings#linkedin",
};

function doneText(d: Done): string {
  switch (d.kind) {
    case "whatsapp": return `WhatsApp is connected${d.displayPhone ? `: ${d.displayPhone}` : ""}${d.verifiedName ? ` (${d.verifiedName})` : ""}.`;
    case "google": return `Google is connected as ${d.email}${d.products?.length ? ` (${d.products.length} product${d.products.length > 1 ? "s" : ""})` : ""}.`;
    case "zoho":
    case "microsoft": return `Email now goes out from ${d.email}.`;
    case "linkedin": return `LinkedIn is connected${d.name || d.email ? ` as ${d.name || d.email}` : ""}.`;
    default: {
      const parts = [d.pageName && `${d.pageName}${d.igUsername ? ` and @${d.igUsername}` : ""}`, d.pixelName && `Pixel ${d.pixelName} for the Conversions API`].filter(Boolean);
      return `Connected to ${parts.join(", and ")}.`;
    }
  }
}

/** Back from the DBS connect service: finish connecting */
export default function ConnectFinishPage() {
  const [kind, setKind] = useState<Kind>("facebook");
  const [handoff, setHandoff] = useState("");
  const [pages, setPages] = useState<Page[] | null>(null);
  const [pixels, setPixels] = useState<Pixel[]>([]);
  const [pick, setPick] = useState("");
  const [pixel, setPixel] = useState("");
  const [leads, setLeads] = useState(true);
  const [done, setDone] = useState<Done | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(true);

  async function finish(body: Record<string, unknown>) {
    setBusy(true); setErr("");
    const r = await fetch("/api/connect/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(d.error || "Could not finish connecting"); return; }
    if (d.done) { setDone(d); return; }
    if (d.pages) {
      setPages(d.pages); setPixels(d.pixels ?? []);
      if (d.pages.length === 1) setPick(d.pages[0].id);
      if (d.pixels?.length === 1) setPixel(d.pixels[0].id);
    }
  }

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const k = KINDS.find((x) => x === q.get("kind")) ?? "facebook";
    setKind(k);
    if (q.get("error")) { setErr(q.get("error")!); setBusy(false); return; }
    const h = q.get("handoff") || "";
    setHandoff(h);
    if (!h) { setErr("Nothing to finish here. Start from Core settings."); setBusy(false); return; }
    void finish({ kind: k, handoff: h });
  }, []);

  const next = done?.kind === "whatsapp" ? { href: "/crm/inbox", label: "Open the inbox" }
    : done?.kind === "facebook" && done.pageName ? { href: "/crm/social", label: "Open the inbox" }
    : { href: BACK[kind], label: "Back to settings" };
  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <div className="page flex-1 overflow-y-auto">
        <div className="max-w-lg mx-auto px-4 py-10 md:py-16">
          <div className="rounded-2xl border bg-card p-6 space-y-5">
            <h1 className="text-xl font-bold">{TITLE[kind]}</h1>
            {err ? (
              <div className="space-y-4">
                <p role="alert" className="flex gap-2 text-sm text-red-600"><XCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>
                <Link href={BACK[kind]} className="inline-flex h-9 items-center rounded-lg border px-3.5 text-sm font-medium hover:bg-muted">Back to settings</Link>
              </div>
            ) : done ? (
              <div className="space-y-4">
                <p className="flex gap-2 text-sm text-green-700 dark:text-green-400"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{doneText(done)}</p>
                {done.warning && <p className="text-sm rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-2.5">{done.warning}</p>}
                {done.pin && <p className="text-sm rounded-lg bg-muted px-3 py-2.5">Your number&apos;s two-step PIN is <span className="font-mono font-semibold">{done.pin}</span>. Keep it somewhere safe; WhatsApp asks for it if the number is ever moved.</p>}
                <Link href={next.href} className="inline-flex h-9 items-center rounded-lg bg-indigo-600 px-3.5 text-sm font-medium text-white hover:bg-indigo-700">{next.label}</Link>
              </div>
            ) : pages ? (
              <div className="space-y-5">
                {pages.length > 0 && <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Which Page should the CRM use?</p>
                  <div className="space-y-2" role="radiogroup" aria-label="Facebook Page">
                    {pages.map((p) => (
                      <label key={p.id} className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 cursor-pointer ${pick === p.id ? "border-indigo-500 ring-2 ring-indigo-500/20" : "hover:bg-muted/50"}`}>
                        <input type="radio" name="page" checked={pick === p.id} onChange={() => setPick(p.id)} className="accent-indigo-600" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-sm font-medium"><FacebookIcon className="w-3.5 h-3.5 text-blue-600" />{p.name}</span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5"><InstagramIcon className="w-3.5 h-3.5 text-pink-600" />{p.igUsername ? `@${p.igUsername}` : "No Instagram account linked"}</span>
                        </span>
                      </label>
                    ))}
                    {pixels.length > 0 && <label className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 cursor-pointer ${pick === "" ? "border-indigo-500 ring-2 ring-indigo-500/20" : "hover:bg-muted/50"}`}>
                      <input type="radio" name="page" checked={pick === ""} onChange={() => setPick("")} className="accent-indigo-600" />
                      <span className="text-sm">Don&apos;t change the Page</span>
                    </label>}
                  </div>
                  {pick && <label className="flex items-start gap-2 text-sm pt-1"><input type="checkbox" role="switch" className="switch mt-0.5" checked={leads} onChange={(e) => setLeads(e.target.checked)} />
                    <span>Also use it for Instant Form leads<span className="block text-xs text-muted-foreground">Leads from your Facebook and Instagram lead ads arrive in the CRM.</span></span></label>}
                </div>}
                {pixels.length > 0 && <label className="block space-y-1.5">
                  <span className="text-sm text-muted-foreground">Send Qualified and Won leads to this Pixel (Conversions API)</span>
                  <select value={pixel} onChange={(e) => setPixel(e.target.value)} className="w-full h-10 rounded-lg border bg-background px-3 text-sm">
                    <option value="">Don&apos;t send conversions</option>
                    {pixels.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}
                  </select>
                </label>}
                <button type="button" disabled={(!pick && !pixel) || busy} onClick={() => finish({ kind, handoff, choose: true, pageId: pick || undefined, pixelId: pixel || undefined, leads })} className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Connect
                </button>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Finishing up…</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
