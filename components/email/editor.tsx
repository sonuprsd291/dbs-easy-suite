"use client";

/**
 * Email body editor for campaigns, templates and automated emails: formatted text (bold, headings, lists,
 * links, buttons, pictures) with merge fields, or the raw HTML for people pasting a designed email.
 */
import { useEffect, useRef, useState } from "react";
import { Bold, Code2, Heading2, Image as ImageIcon, Italic, Link2, List, ListOrdered, MousePointerClick, Underline, Braces } from "lucide-react";
import { MERGE_FIELDS } from "./shared";

const btn = "h-8 min-w-8 px-1.5 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";

export function EmailEditor({ value, onChange, extraFields = [], minHeight = 260 }: { value: string; onChange: (html: string) => void; extraFields?: { tag: string; label: string }[]; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(false);
  const [fields, setFields] = useState(false);
  // Keep the editable area in step when the value is replaced from outside (a template was picked)
  useEffect(() => { if (!source && ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value; }, [value, source]);
  const sync = () => { if (ref.current) onChange(ref.current.innerHTML); };
  const cmd = (c: string, v?: string) => { ref.current?.focus(); document.execCommand(c, false, v); sync(); };
  const insertHtml = (h: string) => { ref.current?.focus(); document.execCommand("insertHTML", false, h); sync(); };
  const link = () => { const u = window.prompt("Link address (https://…)"); if (u && /^https?:\/\//i.test(u)) cmd("createLink", u); };
  const button = () => {
    const u = window.prompt("Where the button goes (https://…)"); if (!u || !/^https?:\/\//i.test(u)) return;
    const t = window.prompt("Button text", "Book now") || "Open";
    insertHtml(`<p><a href="${u.replace(/"/g, "&quot;")}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${t.replace(/</g, "&lt;")}</a></p>`);
  };
  const image = () => { const u = window.prompt("Picture address (https://…)"); if (u && /^https?:\/\//i.test(u)) insertHtml(`<p><img src="${u.replace(/"/g, "&quot;")}" alt="" style="max-width:100%;height:auto"></p>`); };
  const all = [...MERGE_FIELDS, ...extraFields];
  return (
    <div className="rounded-2xl border border-border/70 bg-card">
      <div className="flex flex-wrap items-center gap-0.5 border-b px-2 py-1.5" role="toolbar" aria-label="Formatting">
        {!source && <>
          <button type="button" className={btn} title="Bold" aria-label="Bold" onMouseDown={(e) => { e.preventDefault(); cmd("bold"); }}><Bold className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Italic" aria-label="Italic" onMouseDown={(e) => { e.preventDefault(); cmd("italic"); }}><Italic className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Underline" aria-label="Underline" onMouseDown={(e) => { e.preventDefault(); cmd("underline"); }}><Underline className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Heading" aria-label="Heading" onMouseDown={(e) => { e.preventDefault(); cmd("formatBlock", "<h2>"); }}><Heading2 className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Bullets" aria-label="Bullets" onMouseDown={(e) => { e.preventDefault(); cmd("insertUnorderedList"); }}><List className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Numbered" aria-label="Numbered list" onMouseDown={(e) => { e.preventDefault(); cmd("insertOrderedList"); }}><ListOrdered className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Link" aria-label="Link" onMouseDown={(e) => { e.preventDefault(); link(); }}><Link2 className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Button" aria-label="Button" onMouseDown={(e) => { e.preventDefault(); button(); }}><MousePointerClick className="w-4 h-4" /></button>
          <button type="button" className={btn} title="Picture" aria-label="Picture" onMouseDown={(e) => { e.preventDefault(); image(); }}><ImageIcon className="w-4 h-4" /></button>
          <span className="relative">
            <button type="button" className={`${btn} gap-1 text-xs font-semibold`} aria-expanded={fields} onMouseDown={(e) => { e.preventDefault(); setFields(!fields); }}><Braces className="w-4 h-4" /> Insert</button>
            {fields && (
              <span className="absolute left-0 top-9 z-20 w-48 rounded-xl border bg-popover p-1 shadow-lg">
                {all.map((f) => <button key={f.tag} type="button" className="block w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted" onMouseDown={(e) => { e.preventDefault(); setFields(false); insertHtml(f.tag); }}>{f.label}</button>)}
              </span>
            )}
          </span>
        </>}
        <button type="button" className={`${btn} ml-auto gap-1 text-xs font-semibold ${source ? "bg-muted text-foreground" : ""}`} aria-pressed={source} onClick={() => setSource(!source)}><Code2 className="w-4 h-4" /> HTML</button>
      </div>
      {source ? (
        <textarea aria-label="Email HTML" value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false}
          className="block w-full resize-y rounded-b-2xl bg-transparent p-3 font-mono text-xs outline-none" style={{ minHeight }} />
      ) : (
        <div ref={ref} role="textbox" aria-multiline aria-label="Email text" contentEditable suppressContentEditableWarning onInput={sync} onBlur={sync}
          className="email-body prose-sm max-w-none px-4 py-3 outline-none [&_a]:text-indigo-600 [&_a]:underline [&_h2]:text-lg [&_h2]:font-bold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_p]:my-2"
          style={{ minHeight }} />
      )}
    </div>
  );
}

/** Shows an email as the reader will see it, safely (no scripts, links open outside) */
export function EmailFrame({ html, className = "", minHeight = 120 }: { html: string; className?: string; minHeight?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(minHeight);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111827;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{margin:0 0 0 6px;padding-left:10px;border-left:2px solid #e5e7eb;color:#4b5563}pre{white-space:pre-wrap}</style></head><body>${html}</body></html>`;
  return (
    <iframe ref={ref} title="Email" sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" srcDoc={doc} className={`w-full rounded-xl border-0 bg-white ${className}`} style={{ height: h }}
      onLoad={() => { const b = ref.current?.contentDocument?.body; if (b) setH(Math.max(minHeight, Math.min(4000, b.scrollHeight + 8))); }} />
  );
}
