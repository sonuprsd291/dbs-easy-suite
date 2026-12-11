"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Sparkles, Undo2 } from "lucide-react";
import { toast } from "@/lib/toast";

/**
 * AI writing help on every text box in the suite: when a multi-line box has focus, a small ✨ button sits in its
 * corner with Improve, Shorter, Polite, Formal and translations. Mounted once in the app shell; shown only when an
 * AI model is set up. A box (or a section) can opt out with data-no-ai.
 */
const ACTIONS = [
  { id: "improve", label: "Improve writing" },
  { id: "shorter", label: "Make shorter" },
  { id: "polite", label: "More polite" },
  { id: "formal", label: "More formal" },
  { id: "english", label: "Translate to English" },
  { id: "hindi", label: "Translate to Hindi" },
  { id: "hinglish", label: "Write in Hinglish" },
] as const;

type Box = HTMLTextAreaElement;
const usable = (el: Element | null): el is Box =>
  !!el && el.tagName === "TEXTAREA" && !(el as Box).readOnly && !(el as Box).disabled && !el.closest("[data-no-ai]");

/** Change a React-controlled box's text so React sees it (as if typed). */
function setText(el: Box, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function AiWriter() {
  const [box, setBox] = useState<Box | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ el: Box; text: string } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const place = useCallback((el: Box | null) => setRect(el && el.isConnected ? el.getBoundingClientRect() : null), []);

  useEffect(() => {
    const onIn = (e: FocusEvent) => {
      const el = e.target as Element;
      if (menuRef.current?.contains(el)) return;
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (usable(el)) { setBox(el); place(el); } else { setBox(null); setOpen(false); }
    };
    const onOut = () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      // Let a click on the button/menu land before hiding
      hideTimer.current = setTimeout(() => {
        const a = document.activeElement;
        if (menuRef.current?.contains(a) || usable(a)) return;
        setBox(null); setOpen(false);
      }, 180);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); };
  }, [place]);

  // Follow the box as the page scrolls, resizes or the box grows
  useEffect(() => {
    if (!box) return;
    const f = () => place(box);
    window.addEventListener("scroll", f, true);
    window.addEventListener("resize", f);
    box.addEventListener("input", f);
    const ro = new ResizeObserver(f); ro.observe(box);
    return () => { window.removeEventListener("scroll", f, true); window.removeEventListener("resize", f); box.removeEventListener("input", f); ro.disconnect(); };
  }, [box, place]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box?.focus(); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open, box]);

  async function run(action: string) {
    const el = box;
    if (!el) return;
    const text = el.value.trim();
    setOpen(false);
    if (text.length < 2) { toast("Type something first, then pick how to change it"); el.focus(); return; }
    setBusy(true);
    const purpose = el.getAttribute("aria-label") || el.placeholder || el.name || "";
    try {
      const r = await fetch("/api/ai/write", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, action, purpose }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.text) { toast(j.error || "The AI couldn't answer just now"); return; }
      const before = el.value;
      setText(el, j.text);
      setUndo({ el, text: before });
      setTimeout(() => setUndo((u) => (u?.el === el ? null : u)), 12000);
    } catch { toast("No connection. Try again."); }
    finally { setBusy(false); el.focus(); }
  }

  if (!rect || !box || typeof document === "undefined") return null;
  // Bottom-right corner, inside the box; on a short box sit just outside it
  const small = rect.height < 44;
  const top = small ? rect.bottom + 4 : rect.bottom - 34;
  const right = Math.max(4, window.innerWidth - rect.right + (small ? 2 : 6));
  const menuUp = top > window.innerHeight - 320;

  return createPortal(
    <div ref={menuRef} data-no-ai style={{ position: "fixed", top, right, zIndex: 60 }} onMouseDown={(e) => e.preventDefault()}>
      <div className="flex items-center gap-1">
        {undo?.el === box && !busy && (
          <button type="button" onClick={() => { setText(undo.el, undo.text); setUndo(null); undo.el.focus(); }}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-full border bg-card text-xs shadow-sm hover:bg-accent" title="Put back what you had">
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
        )}
        <button type="button" aria-label="AI writing help" aria-haspopup="menu" aria-expanded={open} disabled={busy} title="AI writing help"
          onClick={() => setOpen((o) => !o)}
          className="h-7 w-7 inline-flex items-center justify-center rounded-full border bg-card text-indigo-600 shadow-sm hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950 disabled:opacity-80">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
        </button>
      </div>
      {open && (
        <div role="menu" className={`absolute right-0 ${menuUp ? "bottom-9" : "top-9"} w-52 rounded-xl border bg-popover text-popover-foreground shadow-lg p-1`}>
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">AI writing help</p>
          {ACTIONS.map((a) => (
            <button key={a.id} type="button" role="menuitem" onClick={() => run(a.id)}
              className="w-full text-left rounded-lg px-2.5 py-1.5 text-sm hover:bg-accent">{a.label}</button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
