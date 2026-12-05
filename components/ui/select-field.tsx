"use client";

/**
 * Wrapper is a <span>, not a <div>: selects often sit inside <p> or <label>, where a <div> breaks the page markup.
 * Drop-in replacement for <select>: same props, same children (<option>/<optgroup>), same onChange event.
 * The real <select> stays in the page (invisible) so forms, labels, validation and keyboard focus keep working;
 * on mouse/trackpad it opens our own list, on touch screens the phone's native picker.
 */
import { createPortal } from "react-dom";
import { Children, Fragment, forwardRef, isValidElement, useSyncExternalStore, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

type Item = { kind: "opt"; value: string; label: string; disabled: boolean; i: number } | { kind: "group"; label: string };
/** search: long lists (9+) get a search box, on phones too (our list instead of the native picker) */
type Props = React.SelectHTMLAttributes<HTMLSelectElement> & { search?: boolean };

const DISPLAY = /(^|\s)(!?)(block|inline-block|flex|inline-flex|grid|inline-grid)(?=\s|$)/g;
/** True when an event happened inside an open select list (it floats outside its parent menu, so menus should ignore it). */
export const inSelectList = (t: EventTarget | null) => t instanceof Element && !!t.closest(".sel-pop");

let seq = 0;
const noop = () => () => {};
const fine = () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

/** Set the real select and fire a genuine change event, so the caller's onChange runs as usual */
function choose(sel: HTMLSelectElement, i: number) {
  if (sel.selectedIndex === i) return;
  sel.selectedIndex = i;
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}

type Flat = { value: string; text: string };
const textOf = (n: React.ReactNode): string | null => {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) { let out = ""; for (const x of n) { const t = textOf(x); if (t === null) return null; out += t; } return out; }
  return null; // an element inside an option: let the DOM tell us
};
function flatOptions(children: React.ReactNode, out: Flat[] = []): Flat[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const p = c.props as { value?: unknown; children?: React.ReactNode };
    if (c.type === "option") { const t = textOf(p.children); out.push({ value: p.value !== undefined ? String(p.value) : (t ?? ""), text: (t ?? "").replace(/\s+/g, " ").trim() }); }
    else if (c.type === "optgroup" || c.type === Fragment) flatOptions(p.children, out);
  });
  return out;
}

function readItems(sel: HTMLSelectElement): Item[] {
  const out: Item[] = [];
  let i = 0;
  const opt = (o: HTMLOptionElement, groupOff = false) => { out.push({ kind: "opt", value: o.value, label: o.text, disabled: o.disabled || groupOff, i }); i++; };
  for (const el of Array.from(sel.children)) {
    if (el instanceof HTMLOptGroupElement) {
      out.push({ kind: "group", label: el.label });
      for (const o of Array.from(el.children)) if (o instanceof HTMLOptionElement) opt(o, el.disabled);
    } else if (el instanceof HTMLOptionElement) opt(el);
  }
  return out;
}

export const SelectField = forwardRef<HTMLSelectElement, Props>(function SelectField({ className = "", style, multiple, size, search, ...props }, outer) {
  const ref = useRef<HTMLSelectElement>(null);
  useImperativeHandle(outer, () => ref.current as HTMLSelectElement);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ text: string; empty: boolean } | null>(null); // uncontrolled selects only
  const [dom, setDom] = useState<{ text: string; empty: boolean } | null>(null); // fallback when an option's label isn't plain text
  const idRef = useRef("");
  // The value can differ between server and browser (e.g. "Mine" needs the signed-in user), so the label is redrawn once hydrated
  const hydrated = useSyncExternalStore(noop, () => true, () => false);

  // Work the label out from the children, so the server and the first client render agree
  const opts = flatOptions(props.children);
  const want = props.value !== undefined ? String(props.value) : null;
  const hit = want !== null ? (opts.find((o) => o.value === want) ?? opts[0]) : null;
  const derived = hit ? { text: hit.text, empty: hit.value === "" } : null;
  const fromKids = derived ?? picked ?? (() => { const d = props.defaultValue !== undefined ? String(props.defaultValue) : null; const o = (d !== null && opts.find((x) => x.value === d)) || opts[0]; return o ? { text: o.text, empty: o.value === "" } : null; })();
  const shown = (fromKids && fromKids.text) ? fromKids : (dom ?? fromKids ?? { text: "", empty: false });
  const long = !!search && opts.length > 8;
  const ours = () => long || fine();

  useLayoutEffect(() => {
    if (fromKids?.text) return;
    const s = ref.current; if (!s) return;
    const text = s.selectedOptions[0]?.text ?? "", empty = s.value === "";
    if (text !== dom?.text || empty !== dom?.empty) setDom({ text, empty });
  });

  if (multiple || (size && size > 1)) return <select ref={ref} multiple={multiple} size={size} className={className} style={style} {...props} />;

  const block = /(^|\s)!?(block|w-full|flex-1|grow)(?=\s|$)/.test(className);
  const wrap = `${className.replace(DISPLAY, " ")} ${block ? "grid" : "inline-grid"} sel-field relative items-center ${props.disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`;

  const toggle = () => { if (props.disabled) return; if (!idRef.current) idRef.current = `sel-list-${++seq}`; setOpen((o) => !o); };

  return (
    <span className={wrap} style={style} data-open={open || undefined} onClick={long ? (e) => { if (e.target === ref.current || !e.currentTarget.contains(e.target as Node)) return; /* a <label> around us re-sends the click to the select; clicks in the list (a portal) bubble here too */ ref.current?.focus(); toggle(); } : undefined}>
      <select
        ref={ref}
        {...props}
        aria-expanded={open}
        aria-controls={open ? idRef.current : undefined}
        className={`col-start-1 row-start-1 appearance-none bg-transparent border-0 p-0 pr-6 m-0 w-full h-full min-w-0 opacity-0 [font:inherit] cursor-[inherit] outline-none ${long ? "pointer-events-none" : ""}`}
        onMouseDown={(e) => {
          props.onMouseDown?.(e);
          if (e.defaultPrevented || e.button !== 0 || !ours()) return;
          e.preventDefault(); e.currentTarget.focus(); toggle();
        }}
        onKeyDown={(e) => {
          props.onKeyDown?.(e);
          if (e.defaultPrevented || open || !ours()) return;
          if (e.key === " " || e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp" || (e.altKey && e.key === "ArrowDown")) { e.preventDefault(); toggle(); }
        }}
        onChange={(e) => { const s = e.currentTarget, v = { text: s.selectedOptions[0]?.text ?? "", empty: s.value === "" }; if (props.value === undefined) setPicked(v); if (!fromKids?.text) setDom(v); props.onChange?.(e); }}
      />
      <span aria-hidden className="col-start-1 row-start-1 pointer-events-none flex items-center gap-2 min-w-0 overflow-hidden">
        <span key={hydrated ? "c" : "s"} suppressHydrationWarning className={`truncate flex-1 min-w-0 text-left ${shown.empty ? "text-muted-foreground" : ""}`}>{shown.text || "\u00a0"}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 -mr-0.5 text-muted-foreground transition-transform duration-150 ${open ? "rotate-180" : ""}`} strokeWidth={2} />
      </span>
      {open && <PopoverFor get={() => ref.current} id={idRef.current} long={long} onClose={() => setOpen(false)} />}
    </span>
  );
});

function PopoverFor({ get, id, long, onClose }: { get: () => HTMLSelectElement | null; id: string; long: boolean; onClose: () => void }) {
  const [sel, setSel] = useState<HTMLSelectElement | null>(null);
  useLayoutEffect(() => setSel(get()), [get]);
  return sel ? <Popover sel={sel} id={id} long={long} onClose={onClose} /> : null;
}

function Popover({ sel, id, long, onClose }: { sel: HTMLSelectElement; id: string; long: boolean; onClose: () => void }) {
  const [items] = useState(() => readItems(sel));
  const [q, setQ] = useState("");
  const opts = items.filter((x): x is Extract<Item, { kind: "opt" }> => x.kind === "opt");
  const searchable = opts.length > 9 || long;
  const shown = q ? items.filter((x) => x.kind === "opt" && x.label.toLowerCase().includes(q.toLowerCase())) : items;
  const shownOpts = shown.filter((x): x is Extract<Item, { kind: "opt" }> => x.kind === "opt");
  const [active, setActive] = useState(() => Math.max(0, sel.selectedIndex));
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const typed = useRef({ s: "", t: 0 });

  const place = useCallback(() => {
    const r = (sel.parentElement ?? sel).getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const want = Math.min(320, items.length * 36 + (searchable ? 52 : 12));
    const up = below < Math.min(want, 220) && above > below;
    const width = Math.max(r.width, 180);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    setPos(up ? { left, bottom: window.innerHeight - r.top + 6, width, maxH: Math.min(320, above) } : { left, top: r.bottom + 6, width, maxH: Math.min(320, below) });
  }, [sel, items.length, searchable]);

  useLayoutEffect(place, [place]);
  useEffect(() => {
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !sel.parentElement?.contains(t)) onClose(); };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) place(); };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", scroll, true); window.addEventListener("resize", place);
    if (searchable) searchRef.current?.focus();
    return () => { document.removeEventListener("pointerdown", away, true); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", place); };
  }, [sel, onClose, place, searchable]);

  // Keep the highlighted row in view
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active, pos]);

  const pick = (i: number) => {
    const o = opts.find((x) => x.i === i); if (!o || o.disabled) return;
    choose(sel, i);
    onClose(); sel.focus();
  };
  const move = (d: number) => {
    const pool = shownOpts.filter((x) => !x.disabled); if (!pool.length) return;
    const at = pool.findIndex((x) => x.i === active);
    const next = at < 0 ? (d > 0 ? 0 : pool.length - 1) : Math.min(pool.length - 1, Math.max(0, at + d));
    setActive(pool[next].i);
  };
  const keys = (e: KeyboardEvent | React.KeyboardEvent) => {
    const pool = shownOpts.filter((x) => !x.disabled);
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "PageDown") { e.preventDefault(); move(8); }
    else if (e.key === "PageUp") { e.preventDefault(); move(-8); }
    else if (e.key === "Home") { e.preventDefault(); if (pool[0]) setActive(pool[0].i); }
    else if (e.key === "End") { e.preventDefault(); if (pool.length) setActive(pool[pool.length - 1].i); }
    else if (e.key === "Enter" || (e.key === " " && !searchable)) { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); sel.focus(); }
    else if (e.key === "Tab") onClose();
    else if (!searchable && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const now = Date.now(); typed.current = { s: (now - typed.current.t < 600 ? typed.current.s : "") + e.key.toLowerCase(), t: now };
      const hit = pool.find((x) => x.label.toLowerCase().startsWith(typed.current.s));
      if (hit) setActive(hit.i);
    }
  };
  // While the list is open the real select keeps focus (unless there's a search box), so listen on it
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!searchable) return keys(e);
      // Keys that land on the select before the search box has focus go into the search box
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setQ((v) => v + e.key); searchRef.current?.focus(); }
      else keys(e);
    };
    sel.addEventListener("keydown", h);
    return () => sel.removeEventListener("keydown", h);
  });
  useEffect(() => { if (q && shownOpts.length && !shownOpts.some((x) => x.i === active)) setActive((shownOpts.find((x) => !x.disabled) ?? shownOpts[0]).i); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pos) return null;
  const cur = sel.selectedIndex;
  return createPortal(
    <div ref={box} className="sel-pop fixed z-[1000] flex flex-col rounded-xl border bg-popover text-popover-foreground overflow-hidden"
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.width, maxWidth: Math.max(pos.width, 360), maxHeight: pos.maxH }}
      data-side={pos.bottom !== undefined ? "top" : "bottom"} onMouseDown={(e) => e.preventDefault()}>
      {searchable && (
        <div className="relative p-1.5 border-b">
          <Search className="w-3.5 h-3.5 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={keys} placeholder="Search" aria-label="Search options"
            aria-controls={id} aria-activedescendant={`${id}-${active}`}
            className="w-full rounded-md bg-muted/60 !border-0 !shadow-none pl-8 pr-2 py-1.5 text-sm outline-none" />
        </div>
      )}
      <ul ref={list} id={id} role="listbox" className="overflow-y-auto overscroll-contain p-1 text-sm">
        {shown.length === 0 && <li className="px-2.5 py-2 text-muted-foreground">No matches</li>}
        {shown.map((x, k) => x.kind === "group"
          ? <li key={`g${k}`} role="presentation" className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground first:pt-1">{x.label}</li>
          : (
            <li key={x.i} id={`${id}-${x.i}`} data-i={x.i} role="option" aria-selected={x.i === cur} aria-disabled={x.disabled || undefined}
              onMouseMove={() => !x.disabled && x.i !== active && setActive(x.i)} onClick={() => pick(x.i)}
              className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 min-h-8 select-none ${x.disabled ? "opacity-45 cursor-not-allowed" : "cursor-pointer"} ${x.i === active && !x.disabled ? "bg-accent text-accent-foreground" : ""} ${x.i === cur ? "font-medium" : ""}`}>
              <span className="flex-1 min-w-0 truncate">{x.label || "\u00a0"}</span>
              <Check className={`w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400 ${x.i === cur ? "" : "invisible"}`} strokeWidth={2.5} />
            </li>
          ))}
      </ul>
    </div>,
    document.body,
  );
}
