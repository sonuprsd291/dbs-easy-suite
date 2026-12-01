"use client";

/**
 * Building blocks for the phone screens: a large-title header, a search field, chip rows and a bottom sheet.
 * One look across every app; the desktop layouts don't use these.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";

export function PhoneHeader({ title, eyebrow, actions, children }: { title: ReactNode; eyebrow?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="phone-header shrink-0 px-4 pb-3 flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3 min-h-10">
        <div className="min-w-0">
          {eyebrow && <div className="text-[13px] text-muted-foreground truncate">{eyebrow}</div>}
          <h1 className="phone-title truncate">{title}</h1>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export function PhoneIconButton({ label, onClick, children, dot }: { label: string; onClick?: () => void; children: ReactNode; dot?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="m-press relative grid size-10 place-items-center rounded-full bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,.08)] border border-border/50">
      {children}
      {dot && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-indigo-600 ring-2 ring-card" />}
    </button>
  );
}

export function PhoneSearch({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <label className="flex h-11 items-center gap-2 rounded-2xl bg-muted px-3.5 text-muted-foreground">
      <Search className="w-4 h-4 shrink-0" />
      <input type="search" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" data-1p-ignore
        className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground" />
      {value && <button type="button" aria-label="Clear search" onClick={() => onChange("")} className="grid size-6 place-items-center rounded-full bg-foreground/10"><X className="w-3 h-3" /></button>}
    </label>
  );
}

/** A row of choice chips that scrolls sideways */
export function ChipRow<T extends string>({ items, value, onChange, label }: { items: { id: T; label: ReactNode; count?: number; color?: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector<HTMLElement>("[aria-checked=true]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [value]);
  return (
    <div ref={row} role="radiogroup" aria-label={label} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(it.id)}
            className={`m-press flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold ${on ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "bg-card text-foreground border border-border/60"}`}>
            {it.color && <span className="size-2 rounded-full" style={{ backgroundColor: it.color }} />}
            {it.label}
            {it.count !== undefined && <span className="font-medium opacity-60 tabular-nums">{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Bottom sheet with a grab handle; closes on backdrop tap or Escape */
export function PhoneSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [closing, setClosing] = useState(false);
  const close = () => { setClosing(true); setTimeout(onClose, 180); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  if (typeof document === "undefined") return null;
  // On top of everything, the bottom bar included
  return createPortal(
    <div className="fixed inset-0 z-[60]" onClick={close}>
      <div className={`absolute inset-0 bg-slate-950/45 transition-opacity duration-200 ${closing ? "opacity-0" : "fade-in-fast"}`} />
      <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`${closing ? "translate-y-full" : "sheet-up"} transition-transform duration-200 absolute inset-x-0 bottom-0 max-h-[85dvh] flex flex-col rounded-t-[28px] bg-background shadow-2xl`}
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex justify-center pt-2.5"><span className="h-1.5 w-10 rounded-full bg-border" /></div>
        <div className="flex items-center justify-between px-5 pt-2 pb-3">
          <h2 className="text-lg font-bold truncate">{title}</h2>
          <button type="button" onClick={close} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
    </div>, document.body,
  );
}
