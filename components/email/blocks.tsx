"use client";

/**
 * Email body for campaigns, templates and automated emails: built from blocks (tap one to change it, shown as the
 * reader will see it), or written freely in EmailEditor. Which one it is, is stored in the body (lib/email-blocks.ts).
 */
import { useRef, useState } from "react";
import { AlignCenter, AlignLeft, ArrowDown, ArrowUp, Bold, Copy, Heading2, Image as ImageIcon, LayoutGrid, Loader2, Minus, MousePointerClick, MoveVertical, Plus, Trash2, Type, Upload } from "lucide-react";
import { ACCENT, blockHtml, blockId, bodyToDesign, designToBody, newBlock, safeUrl, stripDesign, type Align, type Block, type BlockType, type Design, type Product } from "@/lib/email-blocks";
import { EmailEditor } from "./editor";
import { Field, input, MERGE_FIELDS } from "./shared";

type Tag = { tag: string; label: string };
const KINDS: { type: BlockType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { type: "heading", label: "Heading", icon: Heading2 }, { type: "text", label: "Text", icon: Type }, { type: "button", label: "Button", icon: MousePointerClick },
  { type: "image", label: "Picture", icon: ImageIcon }, { type: "products", label: "Two products", icon: LayoutGrid }, { type: "divider", label: "Line", icon: Minus }, { type: "space", label: "Space", icon: MoveVertical },
];
const label = (t: BlockType) => KINDS.find((k) => k.type === t)!.label;
const tool = "grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30";
const area = `${input} h-auto py-2`;

/** What's written so far, as blocks. Lists and odd layouts become plain text. */
function toDesign(html: string): Design {
  const doc = new DOMParser().parseFromString(html, "text/html"), blocks: Block[] = [];
  const words = (el: Element) => {
    const c = el.cloneNode(true) as Element;
    c.querySelectorAll("br").forEach((x) => x.replaceWith("\n"));
    c.querySelectorAll("b,strong").forEach((x) => { if (x.textContent?.trim()) x.replaceWith(`**${x.textContent.trim()}**`); });
    c.querySelectorAll("a[href]").forEach((x) => { const u = x.getAttribute("href")!, s = x.textContent?.trim() ?? ""; x.replaceWith(s === u ? u : `${s} ${u}`); });
    return (c.textContent ?? "").replace(/[ \t\u00a0]+/g, " ").trim();
  };
  const text = (s: string) => {
    const last = blocks[blocks.length - 1];
    if (last?.type === "text") last.text += `\n\n${s}`; else blocks.push({ ...(newBlock("text") as Block & { type: "text" }), text: s });
  };
  for (const el of doc.body.querySelectorAll("h1,h2,h3,p,li,img,div")) {
    if (el.parentElement?.closest("p,li,h1,h2,h3") || (el.tagName === "DIV" && el.querySelector("h1,h2,h3,p,li,img,div"))) continue;
    const img = el.matches("img") ? el : el.querySelector("img"), a = el.querySelector("a[href][style*='inline-block']");
    if (img) { blocks.push({ ...(newBlock("image") as Block & { type: "image" }), src: img.getAttribute("src") ?? "", alt: img.getAttribute("alt") ?? "" }); continue; }
    if (a) { blocks.push({ ...(newBlock("button") as Block & { type: "button" }), text: a.textContent?.trim() || "Open", url: a.getAttribute("href") ?? "" }); continue; }
    const s = words(el);
    if (!s) continue;
    if (/^H\d$/.test(el.tagName)) blocks.push({ ...(newBlock("heading") as Block & { type: "heading" }), text: s });
    else text(el.tagName === "LI" ? `• ${s}` : s);
  }
  if (!blocks.length) { const s = words(doc.body); if (s) text(s); }
  return { accent: ACCENT, blocks: blocks.length ? blocks : [newBlock("heading"), newBlock("text"), newBlock("button")] };
}

export function EmailBody({ value, onChange, extraFields = [], minHeight }: { value: string; onChange: (body: string) => void; extraFields?: Tag[]; minHeight?: number }) {
  const design = bodyToDesign(value);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span className="font-semibold text-muted-foreground">Email</span>
        <button type="button" className="font-semibold text-indigo-600"
          onClick={() => { if (!design) { if (!/<(table|style|ul|ol)\b/i.test(value) || window.confirm("Turn this into blocks? Text, buttons and pictures are kept, but other formatting is lost.")) onChange(designToBody(toDesign(value))); } else if (window.confirm("Edit this as free text? It keeps its look, but can't be opened as the same blocks again.")) onChange(stripDesign(value)); }}>
          {design ? "Edit as text or HTML" : "Use blocks"}
        </button>
      </div>
      {design ? <BlockEditor design={design} onChange={(d) => onChange(designToBody(d))} fields={[...MERGE_FIELDS, ...extraFields]} /> : <EmailEditor value={value} onChange={onChange} extraFields={extraFields} minHeight={minHeight} />}
    </div>
  );
}

function BlockEditor({ design, onChange, fields }: { design: Design; onChange: (d: Design) => void; fields: Tag[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const { blocks, accent } = design;
  const put = (next: Block[]) => onChange({ ...design, blocks: next });
  const change = (b: Block) => put(blocks.map((x) => (x.id === b.id ? b : x)));
  const move = (i: number, by: number) => { const n = [...blocks]; [n[i], n[i + by]] = [n[i + by], n[i]]; put(n); };
  // New blocks go under the one being worked on
  const add = (type: BlockType) => { const b = newBlock(type), i = blocks.findIndex((x) => x.id === open); put(i < 0 ? [...blocks, b] : [...blocks.slice(0, i + 1), b, ...blocks.slice(i + 1)]); setOpen(b.id); };
  return (
    <div className="rounded-2xl border border-border/70 bg-card">
      <div className="space-y-1 rounded-t-2xl bg-white p-2 sm:p-4" style={{ colorScheme: "light" }}>
        {!blocks.length && <p className="py-8 text-center text-sm text-gray-500">Empty. Add the first block below.</p>}
        {blocks.map((b, i) => {
          const html = blockHtml(b, accent), on = open === b.id;
          return (
            <div key={b.id} className={`rounded-xl border ${on ? "border-indigo-500" : "border-transparent hover:border-gray-300"}`}>
              <div role="button" tabIndex={0} aria-expanded={on} aria-label={`Edit ${label(b.type).toLowerCase()} ${i + 1}`} onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(on ? null : b.id); }}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(on ? null : b.id); } }}
                className="cursor-pointer p-2.5" style={{ fontFamily: "Arial,Helvetica,sans-serif", overflowWrap: "anywhere" }}>
                {html ? <div inert dangerouslySetInnerHTML={{ __html: html }} /> : <p className="rounded-lg border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-500">{EMPTY[b.type] ?? label(b.type)}</p>}
              </div>
              {on && (
                <div className="space-y-3 rounded-b-xl border-t bg-card p-3 text-foreground">
                  <div className="flex items-center gap-0.5">
                    <span className="mr-auto text-sm font-semibold">{label(b.type)}</span>
                    <button type="button" className={tool} disabled={!i} onClick={() => move(i, -1)} aria-label="Move up" title="Move up"><ArrowUp className="w-4 h-4" /></button>
                    <button type="button" className={tool} disabled={i === blocks.length - 1} onClick={() => move(i, 1)} aria-label="Move down" title="Move down"><ArrowDown className="w-4 h-4" /></button>
                    <button type="button" className={tool} onClick={() => { const c = { ...structuredClone(b), id: blockId() }; put([...blocks.slice(0, i + 1), c, ...blocks.slice(i + 1)]); setOpen(c.id); }} aria-label="Duplicate" title="Duplicate"><Copy className="w-4 h-4" /></button>
                    <button type="button" className={`${tool} hover:text-red-600`} onClick={() => { put(blocks.filter((x) => x.id !== b.id)); setOpen(null); }} aria-label="Delete block" title="Delete"><Trash2 className="w-4 h-4" /></button>
                  </div>
                  <BlockForm b={b} onChange={change} fields={fields} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t p-2.5">
        <Plus className="w-4 h-4 text-muted-foreground" aria-hidden />
        {KINDS.map((k) => <button key={k.type} type="button" onClick={() => add(k.type)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold hover:bg-muted"><k.icon className="w-3.5 h-3.5" />{k.label}</button>)}
        <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">Colour<input type="color" value={accent} onChange={(e) => onChange({ ...design, accent: e.target.value })} className="h-8 w-10 rounded-lg border bg-card p-1" /></label>
      </div>
    </div>
  );
}
const EMPTY: Partial<Record<BlockType, string>> = { heading: "Heading: tap to write", text: "Text: tap to write", button: "Button: add its link, or it's left out", image: "Picture: tap to choose one, or it's left out", products: "Two products: tap to fill in" };

function BlockForm({ b, onChange, fields }: { b: Block; onChange: (b: Block) => void; fields: Tag[] }) {
  switch (b.type) {
    case "heading": case "text": return <><Words value={b.text} onChange={(text) => onChange({ ...b, text })} fields={fields} rows={b.type === "text" ? 6 : 2} /><AlignPick value={b.align} onChange={(align) => onChange({ ...b, align })} /></>;
    case "button": return <><div className="grid gap-3 sm:grid-cols-2"><Field label="Button text"><input value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} className={input} /></Field><LinkField value={b.url} onChange={(url) => onChange({ ...b, url })} fields={fields} /></div><AlignPick value={b.align} onChange={(align) => onChange({ ...b, align })} /></>;
    case "image": return <><Picture value={b.src} onChange={(src) => onChange({ ...b, src })} /><div className="grid gap-3 sm:grid-cols-2"><Field label="Describe it" hint="Shown when pictures are blocked"><input value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} className={input} /></Field><LinkField value={b.url} onChange={(url) => onChange({ ...b, url })} fields={fields} label="Opens (optional)" /></div></>;
    case "products": {
      const set = (i: number, p: Partial<Product>) => onChange({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          {b.items.map((p, i) => (
            <fieldset key={i} className="space-y-3"><legend className="mb-2 text-sm font-semibold">{i ? "Right" : "Left"}</legend>
              <Picture value={p.image} onChange={(image) => set(i, { image })} />
              <Field label="Name"><input value={p.title} onChange={(e) => set(i, { title: e.target.value })} className={input} /></Field>
              <Field label="Price or description"><textarea value={p.text} onChange={(e) => set(i, { text: e.target.value })} rows={2} className={area} /></Field>
              <LinkField value={p.url} onChange={(url) => set(i, { url })} fields={[]} />
              <Field label="Button text"><input value={p.button} onChange={(e) => set(i, { button: e.target.value })} className={input} /></Field>
            </fieldset>
          ))}
        </div>
      );
    }
    default: return null;
  }
}

/** Text with **bold** and merge fields, put in where the cursor is */
function Words({ value, onChange, fields, rows }: { value: string; onChange: (v: string) => void; fields: Tag[]; rows: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (make: (picked: string) => string) => {
    const el = ref.current, a = el?.selectionStart ?? value.length, z = el?.selectionEnd ?? a, s = make(value.slice(a, z));
    onChange(value.slice(0, a) + s + value.slice(z));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + s.length, a + s.length); });
  };
  return (
    <div className="space-y-2">
      <textarea ref={ref} aria-label="Text" value={value} onChange={(e) => onChange(e.target.value)} rows={rows} className={area} />
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button type="button" onClick={() => insert((s) => `**${s || "bold"}**`)} className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 font-semibold hover:bg-muted"><Bold className="w-3.5 h-3.5" /> Bold</button>
        <span className="text-muted-foreground">Insert</span>
        {fields.map((f) => <button key={f.tag} type="button" onClick={() => insert(() => f.tag)} className="h-7 rounded-lg border px-2 font-medium hover:bg-muted">{f.label}</button>)}
      </div>
    </div>
  );
}

function AlignPick({ value, onChange }: { value: Align; onChange: (a: Align) => void }) {
  return (
    <div role="radiogroup" aria-label="Position" className="inline-flex rounded-lg border p-0.5">
      {([["left", AlignLeft, "Left"], ["center", AlignCenter, "Centre"]] as const).map(([v, Icon, name]) => <button key={v} type="button" role="radio" aria-checked={value === v} aria-label={name} title={name} onClick={() => onChange(v)} className={`grid h-7 w-9 place-items-center rounded-md ${value === v ? "bg-muted text-foreground" : "text-muted-foreground"}`}><Icon className="w-4 h-4" /></button>)}
    </div>
  );
}

function LinkField({ value, onChange, fields, label: l = "Link" }: { value: string; onChange: (v: string) => void; fields: Tag[]; label?: string }) {
  const invoice = fields.some((f) => f.tag === "{{invoice_link}}");
  return (
    <Field label={l} hint={value.trim() && !safeUrl(value) ? <span className="text-red-600">That isn&apos;t a web address yet</span> : invoice && !value ? <button type="button" onClick={() => onChange("{{invoice_link}}")} className="font-semibold text-indigo-600">Use the invoice link</button> : undefined}>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://" inputMode="url" className={input} />
    </Field>
  );
}

/** Phone photos are many MB: anything big is made 1200px wide first */
async function shrink(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp || (bmp.width <= 1200 && file.size < 500_000)) return file;
  const c = document.createElement("canvas"), k = Math.min(1, 1200 / bmp.width);
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b ?? file), "image/jpeg", 0.85));
}
function Picture({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr("");
    try {
      const form = new FormData();
      form.append("file", await shrink(file), file.name);
      const r = await fetch("/api/email/images", { method: "POST", body: form }), d = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
      if (r.ok && d.url) onChange(d.url); else setErr(d.error ?? "Couldn't upload it");
    } catch { setErr("Network problem. Try again."); }
    setBusy(false);
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-indigo-500">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {value ? "Change" : "Upload"}
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <input aria-label="Picture address" value={value} onChange={(e) => onChange(e.target.value)} placeholder="or paste a picture address" className={input} />
      </div>
      {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
    </div>
  );
}
