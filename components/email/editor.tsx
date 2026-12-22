"use client";

/**
 * Email body editor for campaigns, templates and automated emails: formatted text (bold, headings, lists,
 * links, buttons, pictures) with merge fields, or the raw HTML for people pasting a designed email.
 */
import { useEffect, useRef, useState } from "react";
import { Bold, Code2, Heading2, Image as ImageIcon, Italic, Link2, List, ListOrdered, MousePointerClick, Underline, Braces } from "lucide-react";
import { MERGE_FIELDS } from "./shared";

const btn = "h-8 min-w-8 px-1.5 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";

export function EmailEditor({ value, onChange, extraFields = [], minHeight = 260, maxHeight, fields: showFields = true, onKeyDown, autoFocus }: { value: string; onChange: (html: string) => void; extraFields?: { tag: string; label: string }[]; minHeight?: number; maxHeight?: number; fields?: boolean; onKeyDown?: (e: React.KeyboardEvent) => void; autoFocus?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(false);
  const [fields, setFields] = useState(false);
  // Keep the editable area in step when the value is replaced from outside (a template was picked)
  useEffect(() => { if (!source && ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value; }, [value, source]);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  const sync = () => { if (ref.current) onChange(ref.current.innerHTML); };
  // Lists and headings can drop the caret to the start of the line; put it back where it was (same number of characters after it)
  const keepCaret = (run: () => void) => {
    const root = ref.current, sel = window.getSelection();
    const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (!root || !sel || !r || !r.collapsed || !root.contains(r.endContainer)) return run();
    const tail = document.createRange();
    tail.setStart(r.endContainer, r.endOffset); tail.setEnd(root, root.childNodes.length);
    const after = tail.toString().length;
    run();
    const texts: Text[] = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) texts.push(n as Text);
    let left = after;
    for (let i = texts.length - 1; i >= 0; i--) {
      const len = texts[i].length;
      if (left <= len) { const c = document.createRange(); c.setStart(texts[i], len - left); c.collapse(true); sel.removeAllRanges(); sel.addRange(c); return; }
      left -= len;
    }
  };
  const cmd = (c: string, v?: string) => {
    if (document.activeElement !== ref.current) ref.current?.focus();
    const go = () => document.execCommand(c, false, v);
    if (/^(insert(Un)?orderedList|formatBlock)$/.test(c)) keepCaret(go); else go();
    sync();
  };
  const insertHtml = (h: string) => { if (document.activeElement !== ref.current) ref.current?.focus(); document.execCommand("insertHTML", false, h); sync(); };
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
          {showFields && <span className="relative">
            <button type="button" className={`${btn} gap-1 text-xs font-semibold`} aria-expanded={fields} onMouseDown={(e) => { e.preventDefault(); setFields(!fields); }}><Braces className="w-4 h-4" /> Insert</button>
            {fields && (
              <span className="absolute left-0 top-9 z-20 w-48 rounded-xl border bg-popover p-1 shadow-lg">
                {all.map((f) => <button key={f.tag} type="button" className="block w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted" onMouseDown={(e) => { e.preventDefault(); setFields(false); insertHtml(f.tag); }}>{f.label}</button>)}
              </span>
            )}
          </span>}
        </>}
        <button type="button" className={`${btn} ml-auto gap-1 text-xs font-semibold ${source ? "bg-muted text-foreground" : ""}`} aria-pressed={source} onClick={() => setSource(!source)}><Code2 className="w-4 h-4" /> HTML</button>
      </div>
      {source ? (
        <textarea aria-label="Email HTML" value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} onKeyDown={onKeyDown} placeholder="Paste or write HTML"
          className="block w-full resize-y rounded-b-2xl bg-transparent p-3 font-mono text-xs outline-none" style={{ minHeight, maxHeight }} />
      ) : (
        <div ref={ref} role="textbox" aria-multiline aria-label="Email text" contentEditable suppressContentEditableWarning onInput={sync} onBlur={sync} onKeyDown={onKeyDown}
          className="email-body prose-sm max-w-none px-4 py-3 outline-none [&_a]:text-indigo-600 [&_a]:underline [&_h2]:text-lg [&_h2]:font-bold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_p]:my-2"
          style={{ minHeight, maxHeight, overflowY: maxHeight ? "auto" : undefined }} />
      )}
    </div>
  );
}

/**
 * Shows an email as the reader will see it, safely (no scripts, links open outside). Never breaks the page:
 * images and long words fit, and a layout wider than the space (a 600px newsletter in a phone bubble) is scaled
 * down to fit, like a mail app does. Grows to the email's full height, re-measured when pictures load or the width changes.
 */
export function EmailFrame({ html, className = "", minHeight = 120 }: { html: string; className?: string; minHeight?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(minHeight);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html,body{margin:0}body{padding:12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111827;overflow-wrap:break-word;-webkit-text-size-adjust:100%}img{max-width:100%;height:auto}video{max-width:100%}pre{white-space:pre-wrap}blockquote{margin:0 0 0 6px;padding-left:10px;border-left:2px solid #e5e7eb;color:#4b5563}td,th{overflow-wrap:anywhere}a{overflow-wrap:anywhere}</style></head><body>${html}</body></html>`;
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let ro: ResizeObserver | null = null, raf = 0;
    const fit = () => {
      const d = frame.contentDocument, b = d?.body;
      if (!d || !b) return;
      b.style.zoom = "1";
      const avail = frame.clientWidth, need = d.documentElement.scrollWidth;
      const z = avail > 0 && need > avail + 1 ? Math.max(0.3, avail / need) : 1;
      if (z !== 1) b.style.zoom = String(z);
      // The body's own box, not the page's scroll height (that never drops below the frame's current height)
      setH(Math.max(minHeight, Math.ceil(b.getBoundingClientRect().height) + 2));
    };
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    const onLoad = () => {
      fit();
      const d = frame.contentDocument;
      d?.querySelectorAll("img").forEach((i) => { if (!i.complete) i.addEventListener("load", later, { once: true }); });
      ro?.disconnect();
      ro = new ResizeObserver(later);
      ro.observe(frame);
      if (d?.body) ro.observe(d.body);
    };
    frame.addEventListener("load", onLoad);
    if (frame.contentDocument?.readyState === "complete") onLoad();
    return () => { frame.removeEventListener("load", onLoad); ro?.disconnect(); cancelAnimationFrame(raf); };
  }, [doc, minHeight]);
  return (
    <iframe ref={ref} title="Email" sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" srcDoc={doc} scrolling="no" className={`block w-full rounded-xl border-0 bg-white ${className}`} style={{ height: h }} />
  );
}
