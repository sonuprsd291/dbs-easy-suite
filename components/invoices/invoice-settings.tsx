"use client";

import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { GST_STATES, stateFromGstin } from "@/lib/gst";
import { api, btnPrimary, field } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Form = Record<string, string | boolean | number>;
const L = ({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block space-y-1 ${wide ? "sm:col-span-2" : ""}`}>
    <span className="text-xs font-medium text-muted-foreground">{label}</span>{children}
    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

/** part="business": your details, GST, logo and payment (Settings → Company profile); part="numbering": series and defaults (Settings → Invoice numbering). */
export function InvoiceSettings({ part }: { part?: "business" | "numbering" } = {}) {
  const showBiz = part !== "numbering", showNum = part !== "business";
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const r = await api<{ seller: Form; defaults: Form; assets?: Form }>("/api/invoices/settings");
      if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not load" }); return; }
      setF({ ...r.data.seller, ...r.data.defaults, ...(r.data.assets ?? {}) });
    })();
  }, []);

  if (!f) return msg ? <p role="alert" className="text-sm text-red-500">{msg.text}</p> : <div className="skeleton h-64 rounded-xl" />;
  const s = (k: string) => String(f[k] ?? "");
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...(x as Form), [k]: v }));

  async function save() {
    setBusy(true); setMsg(null);
    const r = await api<{ seller: Form; defaults: Form; assets?: Form }>("/api/invoices/settings", { method: "PUT", body: JSON.stringify(f) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not save" }); return; }
    setF({ ...r.data.seller, ...r.data.defaults, ...(r.data.assets ?? {}) }); setMsg({ ok: true, text: "Saved" });
  }

  return (
    <div className="space-y-6">
      {showBiz && <>
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Business details</h2><p className="text-sm text-muted-foreground">Printed on every quote and invoice. Each document keeps a copy, so changing these later doesn&apos;t alter old ones.</p></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <L label="Business name *"><input className={field} value={s("name")} onChange={(e) => set("name", e.target.value)} /></L>
          <L label="GSTIN" hint="Leave blank if you're not GST registered; documents then show no tax.">
            <GstinField inputClassName={field} value={s("gstin")} placeholder="27AAPFU0939F1ZV" filled={!!s("name").trim() && !!s("address").trim()}
              onChange={(v) => { set("gstin", v); const st = stateFromGstin(v); if (st) { set("state", st); if (!s("pan")) set("pan", v.slice(2, 12)); } }}
              onFetched={(d) => setF((x) => ({ ...(x as Form), name: String(x?.name ?? "").trim() ? x!.name : d.tradeName || d.legalName, address: gstAddressText(d) || String(x?.address ?? ""), state: d.state || String(x?.state ?? ""), pan: d.pan }))} />
          </L>
          <L label="Address" wide><textarea className={field + " resize-y"} rows={2} value={s("address")} onChange={(e) => set("address", e.target.value)} /></L>
          <L label="State (for CGST/SGST vs IGST)"><SelectField className={field} value={s("state")} onChange={(e) => set("state", e.target.value)}>
            <option value="">Select state</option>{GST_STATES.map((x) => <option key={x.code} value={x.code}>{x.name} ({x.code})</option>)}</SelectField></L>
          <L label="PAN"><input className={field} value={s("pan")} onChange={(e) => set("pan", e.target.value.toUpperCase())} maxLength={10} /></L>
          <L label="Phone"><input className={field} value={s("phone")} onChange={(e) => set("phone", e.target.value)} /></L>
          <L label="Email"><input className={field} type="email" value={s("email")} onChange={(e) => set("email", e.target.value)} /></L>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" role="switch" className="switch" checked={f.registered !== false} onChange={(e) => set("registered", e.target.checked)} /> Charge GST (I&apos;m GST registered)</label>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">GST compliance</h2><p className="text-sm text-muted-foreground">Sets which rules every invoice is checked against before it&apos;s issued.</p></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" role="switch" className="switch mt-0.5" checked={f.bigTurnover === true} onChange={(e) => set("bigTurnover", e.target.checked)} />
          <span>Turnover was above ₹5 crore in a financial year<span className="block text-xs text-muted-foreground">Then every invoice needs a 6-digit HSN/SAC code. Up to ₹5 crore, B2B invoices need at least 4 digits.</span></span></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" role="switch" className="switch mt-0.5" checked={f.einvoice === true} onChange={(e) => set("einvoice", e.target.checked)} />
          <span>E-invoicing applies to me<span className="block text-xs text-muted-foreground">Required once turnover has crossed ₹5 crore in any year since 2017-18. B2B invoices then need an IRN and signed QR code from the e-invoice portal before they&apos;re issued.</span></span></label>
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Logo and signature</h2><p className="text-sm text-muted-foreground">Printed on every document. A tax invoice must be signed by you or an authorised signatory.</p></div>
        <div className="grid sm:grid-cols-2 gap-4">
          <ImagePick label="Logo" value={s("logo")} onChange={(v) => set("logo", v)} />
          <ImagePick label="Signature (on white or transparent)" value={s("signature")} onChange={(v) => set("signature", v)} />
          <L label="Authorised signatory"><input className={field} value={s("signatory")} maxLength={80} placeholder="e.g. Rahul Sharma" onChange={(e) => set("signatory", e.target.value)} /></L>
          <L label="Designation"><input className={field} value={s("designation")} maxLength={80} placeholder="e.g. Proprietor, Director" onChange={(e) => set("designation", e.target.value)} /></L>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Payment details</h2><p className="text-sm text-muted-foreground">Shown on the invoice. A UPI ID or your bank&apos;s QR code adds scan-to-pay and the customer&apos;s “Pay with UPI” button.</p></div>
        <UpiQrPick image={s("upiQr")} link={s("upiQrLink")} onChange={(image, link) => setF((x) => ({ ...(x as Form), upiQr: image, upiQrLink: link }))} />
        <div className="grid sm:grid-cols-2 gap-3">
          <L label="UPI ID" hint={s("upiQrLink") ? "Payments use the QR code's UPI details above." : undefined}><input className={field} value={s("upi")} placeholder="name@bank" onChange={(e) => set("upi", e.target.value.trim())} /></L>
          <L label="Bank name"><input className={field} value={s("bankName")} onChange={(e) => set("bankName", e.target.value)} /></L>
          <L label="Account holder"><input className={field} value={s("accountName")} onChange={(e) => set("accountName", e.target.value)} /></L>
          <L label="Account number"><input className={field} value={s("accountNo")} onChange={(e) => set("accountNo", e.target.value)} /></L>
          <L label="IFSC"><input className={field} value={s("ifsc")} onChange={(e) => set("ifsc", e.target.value.toUpperCase())} maxLength={11} /></L>
        </div>
      </section>

      </>}
      {showNum && <>
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Numbering &amp; defaults</h2><p className="text-sm text-muted-foreground">Next invoice: <b>{s("nextInvoicePreview")}</b>. Moving from Zoho or another app? Pick the same style and set the next number to carry on your series.</p></div>
        <div className="grid sm:grid-cols-4 gap-3">
          <L label="Numbering style" wide><SelectField className={field} value={s("numberStyle") || "fy"} onChange={(e) => set("numberStyle", e.target.value)}>
            <option value="fy">INV/2026-27/0001, restarts every April</option><option value="continuous">INV-000001, keeps counting (like Zoho)</option></SelectField></L>
          <L label="Next invoice number"><input className={field} inputMode="numeric" value={s("nextInvoiceNumber")} onChange={(e) => set("nextInvoiceNumber", e.target.value.replace(/\D/g, ""))} /></L>
          <L label="Next quote number"><input className={field} inputMode="numeric" value={s("nextQuoteNumber")} onChange={(e) => set("nextQuoteNumber", e.target.value.replace(/\D/g, ""))} /></L>
          <L label="Invoice prefix" hint={s("numberStyle") === "continuous" ? "Up to 10 characters, e.g. INV-" : "Up to 4 characters: GST numbers are at most 16"}><input className={field} value={s("prefixInvoice")} onChange={(e) => set("prefixInvoice", e.target.value)} maxLength={s("numberStyle") === "continuous" ? 10 : 4} /></L>
          <L label="Quote prefix"><input className={field} value={s("prefixQuote")} onChange={(e) => set("prefixQuote", e.target.value)} maxLength={s("numberStyle") === "continuous" ? 10 : 4} /></L>
          <L label="Due in (days)"><input className={field} inputMode="numeric" value={s("dueDays")} onChange={(e) => set("dueDays", e.target.value)} /></L>
          <L label="Quote valid (days)"><input className={field} inputMode="numeric" value={s("quoteDays")} onChange={(e) => set("quoteDays", e.target.value)} /></L>
          <L label="Default terms & conditions" wide><textarea className={field + " resize-y"} rows={3} value={s("terms")} onChange={(e) => set("terms", e.target.value)} /></L>
          <L label="Default customer notes" wide><textarea className={field + " resize-y"} rows={2} value={s("notes")} onChange={(e) => set("notes", e.target.value)} /></L>
        </div>
        <div className="border-t pt-4 space-y-3">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" role="switch" className="switch mt-0.5" checked={f.advances === true} onChange={(e) => set("advances", e.target.checked)} />
            <span><b>Advance payments</b><br /><span className="text-muted-foreground">Proforma invoices to ask for an advance, and GST receipt vouchers when it arrives. The tax invoice later sets the advance off.</span></span></label>
          {f.advances === true && <div className="grid sm:grid-cols-4 gap-3">
            <L label="Proforma prefix"><input className={field} value={s("prefixProforma")} onChange={(e) => set("prefixProforma", e.target.value)} maxLength={s("numberStyle") === "continuous" ? 10 : 4} /></L>
            <L label="Advance receipt prefix" hint="Receipt vouchers follow the 16-character GST rule too"><input className={field} value={s("prefixReceipt")} onChange={(e) => set("prefixReceipt", e.target.value)} maxLength={s("numberStyle") === "continuous" ? 10 : 4} /></L>
          </div>}
        </div>
      </section>
      <WaTemplates invoice={s("waTemplate")} quote={s("waTemplateQuote")} onChange={(k, v) => set(k, v)} />
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">WhatsApp message with the PDF</h2>
          <p className="text-sm text-muted-foreground">Sent with the PDF when the customer has written in the last 24 hours. Leave empty for the built-in wording. You can use {"{{customer}}"}, {"{{name}}"} (first name), {"{{number}}"}, {"{{amount}}"}, {"{{due}}"} (due date), {"{{link}}"} and {"{{business}}"}; the link is added at the end if you leave it out.</p></div>
        <div className="grid sm:grid-cols-2 gap-4">
          <L label="Invoices"><textarea className={`${field} h-auto py-2`} rows={4} maxLength={2000} value={s("waText")} onChange={(e) => set("waText", e.target.value)} placeholder={"Hello {{customer}}, here is your invoice {{number}} from {{business}}.\nAmount due: {{amount}} by {{due}}"} /></L>
          <L label="Quotes"><textarea className={`${field} h-auto py-2`} rows={4} maxLength={2000} value={s("waTextQuote")} onChange={(e) => set("waTextQuote", e.target.value)} placeholder={"Hello {{customer}}, here is your quotation {{number}} from {{business}}.\nTotal: {{amount}}"} /></L>
        </div>
      </section>
      </>}

      <div className="save-bar flex items-center gap-3">
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

/** Pick a PNG/JPG, shrink it to fit 600×240 and keep it as a data URL. */
function ImagePick({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [err, setErr] = useState("");
  function pick(f: File | undefined) {
    setErr("");
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) { setErr("PNG or JPG only"); return; }
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / img.width, 240 / img.height);
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/png");
      if (url.length > 400_000) { setErr("That image is too big. Try a smaller one."); return; }
      onChange(url); URL.revokeObjectURL(img.src);
    };
    img.onerror = () => setErr("Couldn't read that image");
    img.src = URL.createObjectURL(f);
  }
  return (
    <div className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground block">{label}</span>
      <div className="flex items-center gap-3">
        <div className="h-16 w-32 rounded-lg border bg-white grid place-items-center overflow-hidden">{value ? <img src={value} alt="" className="max-h-14 max-w-[120px] object-contain" /> : <span className="text-xs text-slate-400">None</span>}</div>
        <label className="text-sm text-indigo-600 hover:underline cursor-pointer">{value ? "Change" : "Upload"}<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {value && <button type="button" className="text-sm text-muted-foreground hover:text-red-500" onClick={() => onChange("")}>Remove</button>}
      </div>
      {err && <p role="alert" className="text-xs text-red-500">{err}</p>}
    </div>
  );
}

type Tpl = { name: string; language: string; status: string; body: string; headerFormat: string };
const READY = ["invoice_available", "quote_available"];

/**
 * The WhatsApp templates sent when the customer hasn't messaged in 24 hours (WhatsApp won't deliver a typed
 * message then). One click submits the ready-made "Invoice ready" and "Quote ready" templates to Meta.
 */
function WaTemplates({ invoice, quote, onChange }: { invoice: string; quote: string; onChange: (key: "waTemplate" | "waTemplateQuote", v: string) => void }) {
  const [list, setList] = useState<Tpl[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const load = () => api<Tpl[]>("/api/whatsapp/templates").then((r) => {
    if (r.ok && Array.isArray(r.data)) { setList(r.data); setErr(""); } else setErr(r.data.error ?? "Could not load WhatsApp templates");
  });
  useEffect(() => { void load(); }, []);

  async function setup() {
    setBusy(true); setNote("");
    const r = await api<{ results: { name: string; status: string; error?: string }[] }>("/api/whatsapp/templates/presets", { method: "POST", body: JSON.stringify({ names: READY }) });
    setBusy(false);
    if (!r.ok) { setNote(r.data.error ?? "Could not set up the templates"); return; }
    onChange("waTemplate", "invoice_available|en"); onChange("waTemplateQuote", "quote_available|en");
    setNote(r.data.results.map((x) => `${x.name}: ${x.error ?? x.status.toLowerCase()}`).join(" · ") + ". Meta usually approves within minutes to a day. Save to keep the choice.");
    void load();
  }

  const missing = list && READY.some((n) => !list.some((t) => t.name === n && t.language === "en"));
  const pick = (key: "waTemplate" | "waTemplateQuote", value: string, label: string) => {
    const [name, lang = "en"] = value.split("|");
    const t = list?.find((x) => x.name === name && x.language === lang);
    const state = !name || name === "-" ? "" : !list ? "" : !t ? "not set up in WhatsApp yet" : t.status === "APPROVED" ? "approved" : `${t.status.toLowerCase()} at Meta`;
    return (
      <div className="space-y-1.5">
        <L label={label}>
          <SelectField className={field} value={value || "-"} onChange={(e) => onChange(key, e.target.value)}>
            <option value="-">None: offer “Open in WhatsApp”</option>
            {name && name !== "-" && !t && <option value={value}>{name} ({lang})</option>}
            {(list ?? []).map((x) => <option key={`${x.name}|${x.language}`} value={`${x.name}|${x.language}`}>{x.name} ({x.language}){x.status === "APPROVED" ? "" : ` · ${x.status.toLowerCase()}`}</option>)}
          </SelectField>
        </L>
        {state && <p className={`text-xs ${state === "approved" ? "text-green-600" : "text-amber-600"}`}>{state === "approved" ? "Approved: used automatically." : `Not usable yet: ${state}.`}</p>}
        {t && <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-2.5 text-xs">{t.headerFormat === "DOCUMENT" ? "[Invoice PDF]\n" : ""}{t.body}</p>}
      </div>
    );
  };
  return (
    <section className="rounded-xl border bg-card p-6 space-y-4">
      <div><h2 className="text-base font-semibold">WhatsApp</h2>
        <p className="text-sm text-muted-foreground">WhatsApp only delivers a typed message if the customer messaged you in the last 24 hours. After that, invoices and quotes go out with these approved templates; with none, the Send dialog offers “Open in WhatsApp”.</p></div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={busy || !!err} onClick={setup}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Set up ready-made templates</button>
        <span className="text-xs text-muted-foreground">{missing === false ? "“Invoice ready” and “Quote ready” are in your WhatsApp account." : "Submits “Invoice ready” and “Quote ready” to Meta for approval."}</span>
      </div>
      {note && <p role="status" className="text-sm">{note}</p>}
      {err && <p className="text-xs text-muted-foreground">{err}</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        {pick("waTemplate", invoice, "Invoices")}
        {pick("waTemplateQuote", quote, "Quotes")}
      </div>
      <p className="text-xs text-muted-foreground">Your own template? Its variables are filled in order: {"{{1}}"} customer name, {"{{2}}"} number, {"{{3}}"} amount due, {"{{4}}"} link, {"{{5}}"} your business name. A document header gets the PDF.</p>
    </section>
  );
}

/**
 * Upload the business's UPI QR code (e.g. the merchant QR from the bank's business app). It is read here, so
 * "Pay with UPI" pays exactly that merchant ID with the amount filled in; the image itself prints if it can't be read.
 */
function UpiQrPick({ image, link, onChange }: { image: string; link: string; onChange: (image: string, link: string) => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function pick(f: File | undefined) {
    setErr("");
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) { setErr("PNG or JPG only (a screenshot of the QR works)"); return; }
    setBusy(true);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(f); });
      const read = (max: number) => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        return c;
      };
      const jsQR = (await import("jsqr")).default;
      let text = "";
      for (const size of [1600, 1000, 600]) {
        const c = read(size);
        const code = jsQR(c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (code?.data) { text = code.data.trim(); break; }
      }
      let url = read(700).toDataURL("image/jpeg", 0.9);
      if (url.length > 590_000) url = read(500).toDataURL("image/jpeg", 0.85);
      URL.revokeObjectURL(img.src);
      const upi = /^upi:\/\/pay\?/i.test(text) && /[?&]pa=[^&]+/i.test(text);
      onChange(url, upi ? text : "");
      if (!upi) setErr(text ? "This QR code isn't a UPI payment code. It will print as it is, but “Pay with UPI” can't use it." : "Couldn't read the QR code. It will print as it is; for the “Pay with UPI” button, upload a sharper image or a screenshot of just the QR.");
    } catch { setErr("Couldn't read that image"); }
    setBusy(false);
  }
  const q = link ? new URLSearchParams(link.replace(/^upi:\/\/pay\?/i, "")) : null;
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="h-28 w-28 rounded-lg border bg-white grid place-items-center overflow-hidden shrink-0">{image ? <img src={image} alt="UPI QR code" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-slate-400 text-center px-2">No QR code</span>}</div>
      <div className="space-y-1.5 min-w-0 text-sm">
        <span className="text-xs font-medium text-muted-foreground block">UPI QR code</span>
        <div className="flex items-center gap-3">
          <label className="text-indigo-600 hover:underline cursor-pointer">{busy ? "Reading…" : image ? "Change" : "Upload"}<input type="file" accept="image/png,image/jpeg" className="hidden" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {image && <button type="button" className="text-muted-foreground hover:underline" onClick={() => { onChange("", ""); setErr(""); }}>Remove</button>}
        </div>
        {q && <p className="text-green-700 dark:text-green-400 break-all">Pays {q.get("pn") ? `${q.get("pn")} · ` : ""}{q.get("pa")}{q.get("mc") && q.get("mc") !== "0000" ? " · business (merchant) ID" : ""}</p>}
        {!image && <p className="text-xs text-muted-foreground">Use the QR from your bank&apos;s business app (e.g. HDFC SmartHub Vyapar, PhonePe or Google Pay for Business). Customers&apos; apps accept payments to business QR codes.</p>}
        {err && <p role="alert" className="text-xs text-amber-600">{err}</p>}
      </div>
    </div>
  );
}
