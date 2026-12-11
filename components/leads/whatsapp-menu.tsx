"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { WaTemplateFields, tplReady, type WaTpl } from "@/components/leads/wa-template-fields";
import { fillTemplate, loadTemplates, type Template } from "@/components/leads/template-picker";
import { inSelectList } from "@/components/ui/select-field";

type L = { id: string; name?: string; company?: string | null; phone?: string | null };

/** Chat icon next to the phone: open WhatsApp (blank or with a saved message) or send an approved template through the API. */
export function WhatsAppMenu({ lead, digits, onSent }: { lead: L; digits: string; onSent?: () => void }) {
  const { user } = useCurrentUser();
  const { whatsappEnabled } = usePublicConfig();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Template[]>([]);
  const [tpl, setTpl] = useState<WaTpl>({ name: "", language: "en", params: [] });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) loadTemplates().then((t) => setItems(t.filter((x) => x.channel !== "email"))); }, [open]);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !inSelectList(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const go = (text?: string) => { window.open(`https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`, "_blank", "noopener"); setOpen(false); };

  async function sendTemplate() {
    setBusy(true); setMsg(null);
    const params = tpl.params.map((x) => fillTemplate(x, lead, user?.name));
    const r = await fetch(`/api/leads/${lead.id}/whatsapp-template`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: tpl.name, language: tpl.language, params }) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false);
    if (r?.ok) { setMsg({ ok: true, text: "Sent" }); onSent?.(); } else setMsg({ ok: false, text: d?.error ?? "Could not send" });
  }

  const field = "w-full rounded-md border bg-background px-2 py-1 text-xs";
  return (
    <div ref={ref} className="relative ml-2 inline-block align-middle">
      <button type="button" onClick={() => setOpen((o) => !o)} title="WhatsApp" aria-label="WhatsApp options" className="inline-flex text-muted-foreground hover:text-green-600">
        <MessageSquare className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute left-0 top-6 z-30 w-72 rounded-lg border bg-popover text-popover-foreground shadow-lg p-2 space-y-2 text-sm">
          <button onClick={() => go()} className="w-full text-left rounded px-2 py-1.5 hover:bg-muted">Open WhatsApp (blank)</button>
          {items.length > 0 && (
            <div>
              <p className="px-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Open with a saved message</p>
              <div className="max-h-40 overflow-auto">
                {items.map((t) => <button key={t.id} onClick={() => go(fillTemplate(t.body, lead, user?.name))} className="w-full text-left rounded px-2 py-1.5 hover:bg-muted truncate">{t.name}</button>)}
              </div>
            </div>
          )}
          {whatsappEnabled && (
            <div className="border-t pt-2 space-y-1.5">
              <p className="px-1 text-[11px] uppercase tracking-wide text-muted-foreground">Send approved template (no app needed)</p>
              <WaTemplateFields field={field} value={tpl} onChange={setTpl} quick="lead" />
              <button onClick={sendTemplate} disabled={busy || !tplReady(tpl)} className="w-full rounded-md bg-green-600 text-white py-1.5 text-xs font-medium disabled:opacity-50">{busy ? "Sending…" : "Send template"}</button>
              {msg && <p className={`text-xs ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
