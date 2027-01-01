"use client";

/**
 * Keyboard shortcuts that match BUSY accounting software (busy.in/shortcut-keys-busy-software),
 * so people moving from BUSY keep their muscle memory.
 *
 * - Global keys (Ctrl+F8 new sale, Ctrl+B balance sheet, F10 calculator…) work on every page.
 * - Voucher keys (F2 save, F8 delete, Alt+X cancel, F12 duplicate, Alt+P print…) run whatever the
 *   open screen registered with `useShortcutActions`.
 * - Ctrl+Alt+M/A/T/D/P/H/F open the BUSY-style menus (a searchable command list).
 * A few keys are kept by the browser itself (Ctrl+T, F6, F11, F12 in some browsers); each has a
 * second key that always works, shown in the F1 help.
 */
import { useRouter, usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calculator, Keyboard, Search, Star, X } from "lucide-react";
import { useGo } from "@/components/layout/use-go";
import { logout } from "@/components/auth/use-current-user";
import { createPortal } from "react-dom";

export type VoucherAction = "save" | "new" | "delete" | "cancel" | "duplicate" | "print" | "edit" | "list" | "changeType" | "pick";
type Actions = Partial<Record<VoucherAction, () => void>>;

// ── screen actions registry (the open editor registers its buttons) ─────────
let current: Actions = {};
/** Give the shortcut keys this screen's actions: { save, delete, cancel, duplicate, print, edit, new, list, changeType }. */
export function useShortcutActions(actions: Actions) {
  const ref = useRef(actions);
  useEffect(() => { ref.current = actions; });
  useEffect(() => {
    const proxy: Actions = {};
    for (const k of Object.keys(ref.current) as VoucherAction[]) proxy[k] = () => ref.current[k]?.();
    current = proxy;
    return () => { if (current === proxy) current = {}; };
  }, [Object.keys(actions).sort().join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ── previous / next record (Page Up / Page Down) ─────────────────────────────
/** Lists call this with the ids in the order shown; detail pages then step through them. */
export function rememberRecordOrder(base: string, ids: string[]) {
  try { sessionStorage.setItem("busy.records", JSON.stringify({ base, ids })); } catch { /* storage off */ }
}

// ── standard narrations (F4) ─────────────────────────────────────────────────
const NARRATIONS = [
  "Being cash withdrawn from bank", "Being cash deposited into bank", "Being amount paid as per bill", "Being amount received against invoice",
  "Being salary paid for the month", "Being rent paid for the month", "Being depreciation charged for the year", "Being bank charges debited",
  "Being interest credited by bank", "Being capital introduced by the owner", "Being drawings by the owner", "Being GST paid for the month", "Being TDS deposited",
];

type Cmd = { id: string; label: string; keys?: string; menu: "main" | "admin" | "transaction" | "display" | "printing" | "help"; href?: string; run?: () => void };

const COMMANDS: Cmd[] = [
  // Transactions (vouchers)
  { id: "sale", label: "Add sales (invoice)", keys: "Ctrl+F8", menu: "transaction", href: "/invoicing/invoices/new?type=invoice" },
  { id: "purchase", label: "Add purchase (bill)", keys: "Ctrl+F9", menu: "transaction", href: "/accounts/expenses/new?kind=bill" },
  { id: "payment", label: "Add payment (expense paid)", keys: "Ctrl+F5", menu: "transaction", href: "/accounts/expenses/new" },
  { id: "receipt", label: "Add receipt (payment received)", keys: "Ctrl+F6", menu: "transaction", href: "/invoicing/invoices?status=unpaid" },
  { id: "journal", label: "Add journal", keys: "Ctrl+F7", menu: "transaction", href: "/accounts/journals/new" },
  { id: "quote", label: "Add quotation", menu: "transaction", href: "/invoicing/invoices/new?type=quote" },
  { id: "contra", label: "Add contra (bank ↔ cash transfer)", menu: "transaction", href: "/accounts/banking?transfer=1" },
  // Masters
  { id: "account", label: "Add account", keys: "Ctrl+F1", menu: "main", href: "/accounts/chart?new=account" },
  { id: "item", label: "Add item", keys: "Ctrl+F2", menu: "main", href: "/invoicing/items?new=1" },
  { id: "vendor", label: "Add vendor", menu: "main", href: "/accounts/vendors?new=1" },
  { id: "customer", label: "Add customer (contact)", menu: "main", href: "/contacts/new" },
  { id: "bank", label: "Add bank account", menu: "main", href: "/accounts/chart?new=bank" },
  // Display (reports)
  { id: "bs", label: "Balance sheet", keys: "Ctrl+B", menu: "display", href: "/accounts/reports?tab=bs" },
  { id: "tb", label: "Trial balance", keys: "Ctrl+T · Alt+T", menu: "display", href: "/accounts/reports?tab=tb" },
  { id: "pl", label: "Profit and loss", menu: "display", href: "/accounts/reports?tab=pl" },
  { id: "acsum", label: "Account summary", keys: "Ctrl+A", menu: "display", href: "/accounts/chart" },
  { id: "ledger", label: "Account ledger…", keys: "Ctrl+L", menu: "display" },
  { id: "stock", label: "Stock status (items)", keys: "Ctrl+S", menu: "display", href: "/invoicing/items" },
  { id: "itemsum", label: "Item summary", keys: "Ctrl+I", menu: "display", href: "/invoicing/items" },
  { id: "itemledger", label: "Item ledger (sales by item)", keys: "Ctrl+D", menu: "display", href: "/invoicing/reports" },
  { id: "gst", label: "GST summary", keys: "Ctrl+G", menu: "display", href: "/accounts/tax" },
  { id: "daybook", label: "Day book (journal report)", menu: "display", href: "/accounts/journals?kind=" },
  { id: "cash", label: "Cash flow", menu: "display", href: "/accounts/reports?tab=cf" },
  { id: "outstanding", label: "Outstanding receivables", menu: "display", href: "/accounts/reports?tab=ar" },
  { id: "payables", label: "Outstanding payables", menu: "display", href: "/accounts/reports?tab=aging" },
  // Printing
  { id: "print", label: "Print this record", keys: "Alt+P", menu: "printing" },
  { id: "printpage", label: "Print this page", menu: "printing", run: () => window.print() },
  // Administration
  { id: "config", label: "Configuration (Accounts settings)", keys: "Ctrl+F", menu: "admin", href: "/accounts/settings" },
  { id: "core", label: "Company, team and connections", menu: "admin", href: "/settings" },
  { id: "billing", label: "Invoicing settings", menu: "admin", href: "/invoicing/settings" },
  { id: "lock", label: "Transaction locking", menu: "admin", href: "/accounts/settings" },
  { id: "import", label: "Import books (Tally, Zoho, BUSY…)", menu: "admin", href: "/accounts/settings?tab=import" },
  { id: "switch", label: "Switch user", keys: "Ctrl+U", menu: "admin", run: () => { void logout(); } },
  { id: "lockprog", label: "Lock program", keys: "Ctrl+K", menu: "admin", run: () => { void logout(); } },
  // Help
  { id: "help", label: "Shortcut keys (help)", keys: "F1", menu: "help" },
  { id: "calc", label: "Calculator", keys: "F10", menu: "help" },
];
const MENU_TITLE: Record<Cmd["menu"] | "fav" | "all", string> = {
  main: "Main menu: masters", admin: "Administration", transaction: "Transactions", display: "Display (reports)", printing: "Printing", help: "Help", fav: "Favourites", all: "All commands",
};

/** The BUSY shortcut list shown in F1 help: [keys, action, what it does here]. */
export const SHORTCUT_HELP: { group: string; rows: [string, string, string][] }[] = [
  { group: "Vouchers", rows: [
    ["Ctrl+F3", "Add voucher", "New record of the kind you're on"], ["F2", "Save master or voucher", "Saves the open form"], ["F6 · Alt+F6", "Change voucher type", "Expense ↔ bill, invoice ↔ quote"],
    ["F8", "Delete", "Deletes the open record"], ["Alt+X", "Cancel / activate voucher", "Voids or cancels the open record"],
  ] },
  { group: "Global", rows: [
    ["F1", "Help", "This list"], ["Ctrl+F1", "Add account", "New account in the chart"], ["Ctrl+F2", "Add item", "New saved item"], ["F3", "Add master", "Account, item, vendor, customer"],
    ["Ctrl+F5", "Add payment", "New expense paid"], ["Ctrl+F6", "Add receipt", "Record a payment on an invoice"], ["Ctrl+F7", "Add journal", "New journal entry"],
    ["Ctrl+F8", "Add sales", "New invoice"], ["Ctrl+F9", "Add purchase", "New bill"], ["Ctrl+B", "Balance sheet", ""], ["Ctrl+T · Alt+T", "Trial balance", "Most browsers keep Ctrl+T for a new tab"],
    ["Ctrl+S", "Stock status", "Items"], ["Ctrl+A", "Account summary", "Chart of accounts with balances (outside text boxes)"], ["Ctrl+L", "Account ledger", "Pick an account"],
    ["Ctrl+I", "Item summary", "Items"], ["Ctrl+D", "Item ledger", "Sales by item (GST reports)"], ["Ctrl+G", "GST summary", "GSTR-3B summary"], ["Ctrl+U", "Switch user", "Sign out to sign in as someone else"],
    ["Ctrl+F", "Configuration", "Accounts settings"], ["Ctrl+K", "Lock program", "Signs out"], ["F10", "Calculator", "Enter puts the result in the box you were in"],
  ] },
  { group: "On a form or list", rows: [
    ["F4", "Standard narration", "In a narration or notes box"], ["F5", "List of records", "Back to the list"], ["F7", "Repeat last value", "Fills the box with what you last typed in it"],
    ["F9", "Delete row", "Removes the line you're on"], ["F11 · Alt+F11", "Pick from orders", "Turn an accepted quote into an invoice"], ["F12 · Alt+F12", "Copy / duplicate record", ""],
    ["Alt+M", "Modify master", "Edit the open record"], ["Alt+P", "Print record", "PDF of the open record"], ["Page Up / Page Down", "Previous / next record", "In the order of the last list"],
  ] },
  { group: "Menus", rows: [
    ["Ctrl+Alt+M", "Main menu", "Masters"], ["Ctrl+Alt+A", "Administration", ""], ["Ctrl+Alt+T", "Transactions", ""], ["Ctrl+Alt+D", "Display", "Reports"],
    ["Ctrl+Alt+P", "Printing", ""], ["Ctrl+Alt+H", "Help", ""], ["Ctrl+Alt+F", "Favourites", "Star commands to keep them here"],
  ] },
];

const typing = (el: Element | null) => !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);
const lastValues = new Map<string, string>();
const fieldKey = (el: HTMLInputElement | HTMLTextAreaElement) => el.getAttribute("aria-label") || el.name || el.placeholder || el.closest("label")?.textContent?.slice(0, 40) || "";

/** Mounted once (in the sidebar): listens for the keys and owns the menus, help and calculator. */
export function BusyShortcuts() {
  const router = useRouter();
  const openPage = useGo();
  const pathname = usePathname();
  const [menu, setMenu] = useState<Cmd["menu"] | "fav" | "all" | "ledger" | "narration" | null>(null);
  const [help, setHelp] = useState(false);
  const [calc, setCalc] = useState(false);
  const [toast, setToast] = useState("");
  const lastField = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2200); return () => clearTimeout(t); }, [toast]);

  const go = useCallback((href: string) => { setMenu(null); setHelp(false); openPage(href); }, [openPage]);
  const runCmd = useCallback((c: Cmd) => {
    if (c.id === "ledger") { setMenu("ledger"); return; }
    if (c.id === "help") { setMenu(null); setHelp(true); return; }
    if (c.id === "calc") { setMenu(null); setCalc(true); return; }
    if (c.id === "print") { setMenu(null); if (current.print) current.print(); else setToast("Open a record to print it"); return; }
    if (c.run) { setMenu(null); c.run(); return; }
    if (c.href) go(c.href);
  }, [go]);
  const cmd = useCallback((id: string) => runCmd(COMMANDS.find((c) => c.id === id)!), [runCmd]);
  const act = useCallback((a: VoucherAction, fallback?: () => void) => {
    const f = current[a];
    if (f) f(); else if (fallback) fallback(); else setToast("Not available on this screen");
  }, []);

  useEffect(() => {
    // Remember what was typed in each box (F7) and the last box used (calculator)
    const onBlur = (e: FocusEvent) => {
      const el = e.target;
      if ((el instanceof HTMLInputElement && !["checkbox", "radio", "file", "date"].includes(el.type)) || el instanceof HTMLTextAreaElement) {
        lastField.current = el;
        if (el.value.trim()) lastValues.set(fieldKey(el), el.value);
      }
    };
    document.addEventListener("focusout", onBlur);
    return () => document.removeEventListener("focusout", onBlur);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = e.key, ctrl = e.ctrlKey || e.metaKey, alt = e.altKey, shift = e.shiftKey;
      const t = document.activeElement;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      const overlayOpen = menu || help || calc;
      if (overlayOpen && k === "Escape") { stop(); setMenu(null); setHelp(false); setCalc(false); return; }

      // Menus: Ctrl+Alt+letter
      if (ctrl && alt && !shift) {
        const m: Record<string, Cmd["menu"] | "fav"> = { m: "main", a: "admin", t: "transaction", d: "display", p: "printing", h: "help", f: "fav" };
        const v = m[k.toLowerCase()];
        if (v) { stop(); setHelp(false); setMenu(v); return; }
      }
      // Function keys with Ctrl
      if (ctrl && !alt && /^F\d+$/.test(k)) {
        const map: Record<string, () => void> = {
          F1: () => cmd("account"), F2: () => cmd("item"), F3: () => act("new", () => cmd("sale")), F5: () => cmd("payment"), F6: () => cmd("receipt"),
          F7: () => cmd("journal"), F8: () => cmd("sale"), F9: () => cmd("purchase"),
        };
        if (map[k]) { stop(); map[k](); }
        return;
      }
      // Ctrl+letter (not Ctrl+Alt)
      if (ctrl && !alt && !shift && /^[a-z]$/i.test(k)) {
        const l = k.toLowerCase();
        if (l === "a" && typing(t)) return; // select-all in a text box stays select-all
        const map: Record<string, () => void> = {
          b: () => cmd("bs"), t: () => cmd("tb"), s: () => cmd("stock"), a: () => cmd("acsum"), l: () => cmd("ledger"), i: () => cmd("itemsum"),
          d: () => cmd("itemledger"), g: () => cmd("gst"), u: () => cmd("switch"), f: () => cmd("config"), k: () => cmd("lockprog"),
        };
        if (map[l]) { stop(); map[l](); }
        return;
      }
      // Alt+letter / Alt+F-key
      if (alt && !ctrl) {
        const l = k.length === 1 ? k.toLowerCase() : k;
        const map: Record<string, () => void> = {
          x: () => act("cancel"), m: () => act("edit", () => setMenu("main")), p: () => act("print", () => window.print()), t: () => cmd("tb"),
          F6: () => act("changeType"), F11: () => act("pick", () => go("/invoicing/invoices?type=quote&status=accepted")), F12: () => act("duplicate"),
        };
        // Alt+letter on Mac produces symbols; use the physical key
        const code = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : l;
        if (map[code]) { stop(); map[code](); }
        return;
      }
      if (ctrl || alt) return;
      // Plain function keys
      const f: Record<string, () => void> = {
        F1: () => { setMenu(null); setHelp((h) => !h); },
        F2: () => act("save", () => { const form = (t as HTMLElement | null)?.closest("form"); if (form) form.requestSubmit(); else setToast("Nothing to save here"); }),
        F3: () => setMenu("main"),
        F4: () => { if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) { lastField.current = t; setMenu("narration"); } else setToast("Click in a narration or notes box first"); },
        F5: () => act("list", () => setToast("Already on a list")),
        F6: () => act("changeType"),
        F7: () => {
          if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
            const v = lastValues.get(fieldKey(t));
            if (v !== undefined) setNativeValue(t, v); else setToast("Nothing typed in this box before");
          }
        },
        F8: () => act("delete"),
        F9: () => {
          const row = (t as HTMLElement | null)?.closest("li, tr");
          const btn = row?.querySelector<HTMLButtonElement>('button[aria-label^="Remove"]');
          if (btn && !btn.disabled) btn.click(); else setToast("Click in a line first");
        },
        F10: () => setCalc((c) => !c),
        F11: () => act("pick", () => go("/invoicing/invoices?type=quote&status=accepted")),
        F12: () => act("duplicate"),
        PageUp: () => step(-1), PageDown: () => step(1),
      };
      if (f[k]) {
        if ((k === "PageUp" || k === "PageDown") && (typing(t) || !hasSequence(pathname))) return;
        stop(); f[k]();
      }
    };
    const step = (d: number) => {
      try {
        const s = JSON.parse(sessionStorage.getItem("busy.records") ?? "null") as { base: string; ids: string[] } | null;
        if (!s) return;
        const id = pathname.slice(s.base.length + 1).split("/")[0];
        const i = s.ids.indexOf(id);
        const next = s.ids[i + d];
        if (next) router.push(`${s.base}/${next}`); else setToast(d < 0 ? "This is the first record" : "This is the last record");
      } catch { /* storage off */ }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, help, calc, act, cmd, go, pathname, router]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      {menu && menu !== "narration" && <Palette menu={menu} onClose={() => setMenu(null)} onRun={runCmd} onLedger={(id) => go(`/accounts/ledger/${id}`)} />}
      {menu === "narration" && <Narrations onClose={() => setMenu(null)} onPick={(n) => { setMenu(null); const el = lastField.current; if (el) { setNativeValue(el, el.value ? `${el.value} ${n}` : n); el.focus(); } }} />}
      {help && <Help onClose={() => setHelp(false)} />}
      {calc && <Calc onClose={() => setCalc(false)} onUse={(v) => { setCalc(false); const el = lastField.current; if (el && document.contains(el)) { setNativeValue(el, v); el.focus(); } else { void navigator.clipboard?.writeText(v).catch(() => {}); setToast(`${v} copied`); } }} />}
      {toast && <div role="status" className="fixed z-[80] left-1/2 -translate-x-1/2 bottom-24 lg:bottom-8 rounded-full bg-foreground text-background text-sm px-4 py-2 shadow-lg">{toast}</div>}
    </>, document.body);
}

function hasSequence(pathname: string) {
  try { const s = JSON.parse(sessionStorage.getItem("busy.records") ?? "null"); return !!s && pathname.startsWith(s.base + "/"); } catch { return false; }
}
/** Set an input's value so React sees the change. */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, v: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function Overlay({ children, onClose, label, wide }: { children: React.ReactNode; onClose: () => void; label: string; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[10vh]" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} className={`relative w-full ${wide ? "max-w-3xl" : "max-w-lg"} rounded-2xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden`}>{children}</div>
    </div>
  );
}

function useFavs() {
  const [favs, setFavs] = useState<string[]>([]);
  useEffect(() => { try { setFavs(JSON.parse(localStorage.getItem("busy.favs") ?? "[]")); } catch { /* storage off */ } }, []);
  const toggle = (id: string) => setFavs((f) => { const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id]; try { localStorage.setItem("busy.favs", JSON.stringify(n)); } catch { /* storage off */ } return n; });
  return { favs, toggle };
}

function Palette({ menu, onClose, onRun, onLedger }: { menu: Cmd["menu"] | "fav" | "all" | "ledger"; onClose: () => void; onRun: (c: Cmd) => void; onLedger: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const [accts, setAccts] = useState<{ id: string; name: string; code: string }[] | null>(null);
  const { favs, toggle } = useFavs();
  useEffect(() => {
    if (menu !== "ledger") return;
    fetch("/api/accounts/meta", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((m) => setAccts(m ? m.accounts.filter((a: { archived: boolean }) => !a.archived) : []));
  }, [menu]);
  const items = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (menu === "ledger") return (accts ?? []).filter((a) => !t || a.name.toLowerCase().includes(t) || a.code.includes(t)).map((a) => ({ id: a.id, label: a.name, keys: a.code, menu: "display" as const }));
    const base = t ? COMMANDS : menu === "fav" ? COMMANDS.filter((c) => favs.includes(c.id)) : menu === "all" ? COMMANDS : COMMANDS.filter((c) => c.menu === menu);
    return base.filter((c) => !t || c.label.toLowerCase().includes(t) || (c.keys ?? "").toLowerCase().includes(t));
  }, [q, menu, favs, accts]);
  useEffect(() => { setI(0); }, [q, menu]);
  const pick = (n: number) => { const c = items[n]; if (!c) return; if (menu === "ledger") onLedger(c.id); else onRun(c as Cmd); };
  return (
    <Overlay onClose={onClose} label={menu === "ledger" ? "Account ledger" : MENU_TITLE[menu]}>
      <div className="flex items-center gap-2 border-b px-4">
        <Search className="w-4 h-4 text-muted-foreground" />
        <input autoFocus className="flex-1 bg-transparent py-3 text-sm outline-none" placeholder={menu === "ledger" ? "Account name or code" : "Type to search every command"} value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } if (e.key === "Enter") { e.preventDefault(); pick(i); } }} />
        <span className="text-[11px] text-muted-foreground uppercase tracking-wide">{q ? "All" : menu === "ledger" ? "Account ledger" : MENU_TITLE[menu]}</span>
      </div>
      {menu !== "ledger" && !q && (
        <div className="flex gap-1 overflow-x-auto px-3 pt-2 text-xs">
          {(["main", "transaction", "display", "printing", "admin", "help", "fav"] as const).map((m) => <span key={m} className={`whitespace-nowrap rounded-full px-2 py-0.5 ${m === menu ? "bg-foreground text-background" : "text-muted-foreground"}`}>{MENU_TITLE[m].split(":")[0]}</span>)}
        </div>
      )}
      <ul role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
        {menu === "ledger" && !accts && <li className="p-3 text-sm text-muted-foreground">Loading accounts…</li>}
        {!items.length && (menu !== "ledger" || accts) && <li className="p-3 text-sm text-muted-foreground">{menu === "fav" && !q ? "No favourites yet. Open any menu and star the commands you use most." : "Nothing matches."}</li>}
        {items.map((c, n) => (
          <li key={c.id} role="option" aria-selected={n === i} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm cursor-pointer ${n === i ? "bg-accent" : "hover:bg-accent/60"}`} onMouseEnter={() => setI(n)} onClick={() => pick(n)}>
            <span className="mr-auto">{c.label}</span>
            {c.keys && <kbd className="text-[11px] text-muted-foreground font-mono">{c.keys}</kbd>}
            {menu !== "ledger" && <button type="button" aria-label={favs.includes(c.id) ? "Remove from favourites" : "Add to favourites"} onClick={(e) => { e.stopPropagation(); toggle(c.id); }} className="p-1 rounded hover:bg-muted">
              <Star className={`w-3.5 h-3.5 ${favs.includes(c.id) ? "fill-amber-400 text-amber-400" : "text-muted-foreground"}`} /></button>}
          </li>
        ))}
      </ul>
      <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">↑ ↓ to move · Enter to open · Esc to close · F1 for every shortcut</p>
    </Overlay>
  );
}

function Narrations({ onClose, onPick }: { onClose: () => void; onPick: (n: string) => void }) {
  const [q, setQ] = useState("");
  const list = NARRATIONS.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  return (
    <Overlay onClose={onClose} label="Standard narration">
      <div className="flex items-center gap-2 border-b px-4"><Search className="w-4 h-4 text-muted-foreground" />
        <input autoFocus className="flex-1 bg-transparent py-3 text-sm outline-none" placeholder="Standard narration" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onPick(list[0] ?? q); } }} /></div>
      <ul className="max-h-[50vh] overflow-y-auto p-2">{list.map((n) => <li key={n}><button type="button" className="w-full text-left rounded-lg px-3 py-2 text-sm hover:bg-accent" onClick={() => onPick(n)}>{n}</button></li>)}</ul>
    </Overlay>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Overlay onClose={onClose} label="Shortcut keys" wide>
      <div className="flex items-center gap-2 border-b px-5 py-3"><Keyboard className="w-4 h-4" /><h2 className="font-semibold mr-auto">Shortcut keys (same as BUSY)</h2>
        <button aria-label="Close" className="p-1.5 rounded hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
      <div className="max-h-[70vh] overflow-y-auto p-5 grid sm:grid-cols-2 gap-6">
        {SHORTCUT_HELP.map((g) => (
          <section key={g.group}>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{g.group}</h3>
            <dl className="space-y-1.5 text-sm">{g.rows.map(([k, a, d]) => (
              <div key={k + a} className="grid grid-cols-[112px_1fr] gap-2"><dt><kbd className="rounded border bg-muted px-1.5 py-0.5 text-[11px] font-mono">{k}</kbd></dt>
                <dd><span className="font-medium">{a}</span>{d && <span className="block text-xs text-muted-foreground">{d}</span>}</dd></div>
            ))}</dl>
          </section>
        ))}
      </div>
      <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">On a Mac, Cmd works in place of Ctrl. If a key opens something in your browser instead, use the second key shown.</p>
    </Overlay>
  );
}

/** F10 calculator: type a sum, Enter puts the answer in the box you were in (or copies it). */
function Calc({ onClose, onUse }: { onClose: () => void; onUse: (v: string) => void }) {
  const [x, setX] = useState("");
  const res = useMemo(() => evaluate(x), [x]);
  return (
    <Overlay onClose={onClose} label="Calculator">
      <div className="flex items-center gap-2 border-b px-4 py-3"><Calculator className="w-4 h-4" /><h2 className="font-semibold mr-auto">Calculator</h2><button aria-label="Close" className="p-1.5 rounded hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
      <div className="p-4 space-y-3">
        <input autoFocus aria-label="Sum" className="w-full rounded-lg border bg-background px-3 py-2.5 text-lg font-mono" placeholder="e.g. 12500 * 18 / 100" value={x}
          onChange={(e) => setX(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && res !== null) { e.preventDefault(); onUse(String(res)); } }} />
        <p className="text-right text-2xl font-bold tabular-nums min-h-8">{res === null ? (x ? "…" : "") : res.toLocaleString("en-IN", { maximumFractionDigits: 6 })}</p>
        <p className="text-xs text-muted-foreground">+ − × ÷ %, brackets. Enter puts the answer in the box you were in.</p>
      </div>
    </Overlay>
  );
}

/** Safe arithmetic: numbers, + - * / % and brackets (no eval). */
export function evaluate(src: string): number | null {
  const s = src.replace(/[,₹\s]/g, "").replace(/×/g, "*").replace(/÷/g, "/");
  if (!s || !/^[\d.+\-*/%()]+$/.test(s)) return null;
  let p = 0;
  const num = (): number => {
    if (s[p] === "(") { p++; const v = expr(); if (s[p] !== ")") throw 0; p++; return v; }
    if (s[p] === "-") { p++; return -num(); }
    const m = s.slice(p).match(/^\d*\.?\d+/); if (!m) throw 0; p += m[0].length;
    let v = Number(m[0]); if (s[p] === "%") { p++; v /= 100; } return v;
  };
  const term = (): number => { let v = num(); while (s[p] === "*" || s[p] === "/") { const o = s[p++]; const r = num(); v = o === "*" ? v * r : v / r; } return v; };
  const expr = (): number => { let v = term(); while (s[p] === "+" || s[p] === "-") { const o = s[p++]; const r = term(); v = o === "+" ? v + r : v - r; } return v; };
  try { const v = expr(); if (p !== s.length || !Number.isFinite(v)) return null; return Math.round(v * 1e6) / 1e6; } catch { return null; }
}
