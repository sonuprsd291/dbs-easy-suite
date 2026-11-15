"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

/**
 * Keeps a half-filled form from being lost to a stray click outside it (or Esc, or the ×).
 * Once anything inside has been typed into, changed or toggled, closing asks first.
 *
 *   const g = useCloseGuard(onClose);
 *   <div onClick={g.request}> <aside {...g.track} onClick={stop}> {g.bar} … <button data-no-dirty onClick={g.request}>×</button>
 *
 * Saving still calls `onClose` directly, so a successful save closes without asking.
 */
export function useCloseGuard(onClose: () => void, opts: { escape?: boolean; open?: boolean } = {}) {
  const open = opts.open ?? true;
  // A ref, not state: marking a change must not re-render mid-keystroke (that drops the character typed).
  const dirty = useRef(false);
  const setDirty = useCallback((v: boolean) => { dirty.current = v; }, []);
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!open) { dirty.current = false; setAsking(false); } }, [open]);
  const request = useCallback(() => { if (dirty.current) setAsking(true); else onClose(); }, [onClose]);

  useEffect(() => {
    if (opts.escape === false || !open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); if (asking) setAsking(false); else request(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [request, asking, opts.escape, open]);

  const mark = () => { dirty.current = true; };
  const track = {
    onInputCapture: mark,
    onChangeCapture: mark,
    onClickCapture: (e: React.MouseEvent) => {
      const b = (e.target as HTMLElement).closest("button,[role=button],[role=checkbox],[role=switch]");
      if (b && !b.closest("[data-no-dirty]")) mark();
    },
  };

  const bar = asking ? (
    <div role="alertdialog" aria-label="Unsaved changes" data-no-dirty
      className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/60 dark:border-amber-800 px-3 py-2.5 text-sm shadow-sm">
      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
      <span className="mr-auto">You have unsaved changes.</span>
      <span className="flex gap-2 ml-auto">
        <button type="button" onClick={onClose} className="rounded-lg border bg-background px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">Discard</button>
        <button type="button" autoFocus onClick={() => setAsking(false)} className="rounded-lg bg-foreground text-background px-3 py-1.5 text-xs font-medium">Keep editing</button>
      </span>
    </div>
  ) : null;

  return { request, track, bar, setDirty };
}
