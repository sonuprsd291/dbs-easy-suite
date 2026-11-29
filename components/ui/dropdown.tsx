"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { inSelectList } from "@/components/ui/select-field";

export type DropdownOption = { value: string; label: string; color?: string; hint?: string };

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
  /** "sm" for tables and toolbars, "md" (default) for forms. */
  size?: "sm" | "md";
  className?: string;
  /** Match the menu width to the trigger (default) or let it grow to fit its content. */
  menuWidth?: "trigger" | "content";
}

/**
 * Styled replacement for <select>: same look in light and dark, colored dots,
 * keyboard support, and a menu that floats above modals and scroll areas.
 */
export function Dropdown({
  value, onChange, options, placeholder = "Select…", disabled, size = "md", className = "", menuWidth = "trigger", ...rest
}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean; maxH: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 180 && above > below;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left: r.left, width: r.width, up, maxH: Math.min(288, Math.max(120, up ? above : below)) });
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !menuRef.current?.contains(t) && !inSelectList(t)) setOpen(false);
    };
    const onScroll = (e: Event) => { if (!menuRef.current?.contains(e.target as Node) && !inSelectList(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, place]);

  // keep the highlighted row in view
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function openMenu() {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function choose(i: number) {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    btnRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) setActive(i);
    }
  }

  const pad = size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-9 px-3 text-sm";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-label={rest["aria-label"]}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={`inline-flex items-center justify-between gap-2 w-full rounded-lg border border-input bg-background text-foreground
          hover:border-foreground/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500
          disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${pad} ${open ? "border-indigo-500 ring-2 ring-indigo-500/30" : ""} ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected?.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selected.color }} />}
          <span className={`truncate ${selected ? "" : "text-muted-foreground"}`}>{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && pos && createPortal(
        <div
          ref={menuRef}
          id={listId}
          role="listbox"
          style={{
            position: "fixed", left: pos.left, zIndex: 100, maxHeight: pos.maxH,
            ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            ...(menuWidth === "trigger" ? { width: Math.max(pos.width, 140) } : { minWidth: Math.max(pos.width, 140) }),
          }}
          className="pop-in overflow-y-auto rounded-lg border bg-popover text-popover-foreground shadow-xl p-1"
        >
          {options.length === 0 && <div className="px-2.5 py-2 text-sm text-muted-foreground">No options</div>}
          {options.map((o, i) => {
            const isSel = o.value === value;
            return (
              <div
                key={o.value}
                role="option"
                aria-selected={isSel}
                data-i={i}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm cursor-pointer ${i === active ? "bg-accent text-accent-foreground" : ""}`}
              >
                {o.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: o.color }} />}
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{o.label}</span>
                  {o.hint && <span className="block text-xs text-muted-foreground truncate">{o.hint}</span>}
                </span>
                {isSel && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
}
