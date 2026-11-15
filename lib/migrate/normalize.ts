/**
 * Turn whatever was exported (trial balances, account lists, party lists, outstanding reports, Tally
 * masters) into one plain picture: accounts with opening balances, customers and vendors with what
 * they owe, and their unpaid invoices and bills.
 */
import { excelDate, type ReadResult, type Sheet } from "@/lib/migrate/read";
import { GROUP_ROW, mapAccount, type FileKind } from "@/lib/migrate/sources";

export type MAccount = { name: string; code: string; group: string; chain: string[]; opening: number; fromTb: boolean };
export type MParty = { kind: "customer" | "vendor"; name: string; gstin: string; pan: string; email: string; phone: string; address: string; city: string; state: string; pincode: string; balance: number | null };
export type MDoc = { kind: "invoice" | "bill"; number: string; date: string; dueDate: string; party: string; total: number; balance: number };
export type MData = { accounts: MAccount[]; parties: MParty[]; docs: MDoc[] };
export type FileInfo = { key: string; file: string; sheet: string; kind: FileKind; rows: number; columns: string[] };

// ── Small readers ────────────────────────────────────────────────────────────

const H = (s: string) => s.toLowerCase().replace(/[’']/g, " ").replace(/[^a-z0-9#/&]+/g, " ").trim();

/** "₹ 1,23,456.78 Dr", "(1,200.00)", "-500", "1200 Cr" → paise (debit positive when Dr/Cr is given). */
export function amount(raw: string): { v: number; side: "dr" | "cr" | null } | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const side = /\bdr\.?$|\bdebit$/i.test(s) ? "dr" : /\bcr\.?$|\bcredit$/i.test(s) ? "cr" : null;
  const neg = /^\(.*\)$/.test(s.replace(/\s*(dr|cr)\.?$/i, "")) || /^-|-$/.test(s.replace(/[^\d.\-()]/g, ""));
  const num = Number(s.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(num) || !/\d/.test(s)) return null;
  const v = Math.round(num * 100) * (neg ? -1 : 1);
  return { v: side === "cr" ? -Math.abs(v) : side === "dr" ? Math.abs(v) : v, side };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Dates the way Indian software writes them (day first), ISO, Tally's yyyymmdd and Excel day numbers. */
export function date(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  if (/^\d{8}$/.test(s)) return iso(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8));
  if (/^\d{5}(\.\d+)?$/.test(s)) return excelDate(Number(s));
  m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/.exec(s);
  if (m) { let d = +m[1], mo = +m[2]; if (mo > 12 && d <= 12) [d, mo] = [mo, d]; return iso(year(m[3]), mo, d); }
  m = /^(\d{1,2})[\s\-\/.]*([a-z]{3})[a-z]*[\s\-\/.,]*(\d{2,4})$/i.exec(s);
  if (m) return iso(year(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^([a-z]{3})[a-z]*[\s\-.]*(\d{1,2}),?\s*(\d{2,4})$/i.exec(s);
  if (m) return iso(year(m[3]), MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  return "";
}
const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
function iso(y: number, mo: number, d: number) {
  if (!(y > 1990 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return "";
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCMonth() === mo - 1 ? t.toISOString().slice(0, 10) : "";
}

// ── Columns ──────────────────────────────────────────────────────────────────

const COLS = {
  name: ["account name", "ledger name", "name of ledger", "particulars", "ledger", "account", "account title", "display name", "customer name", "vendor name", "supplier name", "party s name", "party name", "party", "contact name", "name", "customer", "vendor", "supplier", "company name"],
  code: ["account code", "a/c code", "code", "account no", "account number", "account #", "alias"],
  group: ["account type", "group name", "account group", "under", "parent group", "primary group", "group", "type", "detail type"],
  debit: ["closing balance debit", "closing debit", "net debit", "debit balance", "debit amount", "dr amount", "closing dr", "debit", "dr"],
  credit: ["closing balance credit", "closing credit", "net credit", "credit balance", "credit amount", "cr amount", "closing cr", "credit", "cr"],
  balance: ["closing balance", "current balance", "net balance", "balance", "opening balance", "op bal", "op balance", "opening bal", "closing bal", "bal", "amount"],
  drcr: ["dr/cr", "dr cr", "drcr", "balance type", "d/c"],
  recv: ["receivable balance", "receivable", "to receive", "receivables"],
  pay: ["payable balance", "payable", "to pay", "payables"],
  gstin: ["gst identification number gstin", "gstin/uin", "gstin uin", "gstin", "gst number", "gst no", "gst in", "gst"],
  pan: ["pan number", "pan no", "income tax number", "it pan", "pan"],
  email: ["emailid", "email id", "email address", "e mail", "email"],
  phone: ["mobile phone", "mobile", "mobile no", "phone number", "work phone", "contact no", "phone no", "phone", "contact"],
  address: ["billing address", "billing street", "billing street1", "address line 1", "address 1", "address", "street"],
  city: ["billing city", "city"],
  state: ["billing state", "state name", "state", "place of supply"],
  pincode: ["billing code", "billing zip", "pin code", "pincode", "zip code", "postal code", "zip", "pin"],
  docNo: ["invoice number", "invoice no", "invoice#", "invoice num", "bill number", "bill no", "bill#", "vendor bill number", "ref no", "ref no.", "reference no", "reference number", "vch no", "voucher no", "document number", "doc no", "num", "number", "no"],
  date: ["invoice date", "bill date", "voucher date", "transaction date", "txn date", "document date", "inv date", "date"],
  due: ["due date", "due on", "payment due date", "due"],
  total: ["invoice total", "bill total", "invoice amount", "bill amount", "total amount", "original amount", "opening amount", "grand total", "total", "amount"],
  docBal: ["balance due", "open balance", "pending amount", "outstanding amount", "amount due", "due amount", "outstanding", "pending", "balance", "closing balance", "balance amount"],
  status: ["invoice status", "bill status", "payment status", "status"],
  party: ["customer name", "vendor name", "supplier name", "party s name", "party name", "display name", "customer", "vendor", "supplier", "party", "name", "company name", "particulars"],
} as const;
type Field = keyof typeof COLS;

/** Find the header row (exports often start with a few title lines) and which column holds what. */
function columns(sheet: Sheet): { header: number; at: Partial<Record<Field, number>>; names: string[] } | null {
  let best: { header: number; at: Partial<Record<Field, number>>; score: number; names: string[] } | null = null;
  for (let r = 0; r < Math.min(30, sheet.rows.length); r++) {
    const cells = sheet.rows[r].map(H);
    if (cells.filter(Boolean).length < 2) continue;
    const at: Partial<Record<Field, number>> = {};
    const used = new Set<number>();
    for (const f of Object.keys(COLS) as Field[]) {
      for (const syn of COLS[f]) {
        const k = H(syn);
        const i = cells.findIndex((c, j) => c === k && (!used.has(j) || f === "docBal" || f === "total" || f === "balance"));
        if (i >= 0) { at[f] = i; if (!["docBal", "total", "balance", "name"].includes(f)) used.add(i); break; }
      }
    }
    const score = Object.keys(at).length;
    if (at.name === undefined && at.docNo === undefined) continue;
    if (score >= 2 && (!best || score > best.score)) best = { header: r, at, score, names: sheet.rows[r] };
  }
  return best;
}

/** What a sheet holds, from its columns and the file/sheet name. */
function classify(file: string, sheet: Sheet, at: Partial<Record<Field, number>>, names: string[]): FileKind {
  const ctx = `${file} ${sheet.name} ${names.join(" ")}`.toLowerCase();
  const purchase = /bill|payable|purchase|creditor|vendor|supplier/.test(ctx), sales = /invoice|receivable|sales|debtor|customer/.test(ctx);
  if (at.docNo !== undefined && (at.docBal !== undefined || at.total !== undefined) && at.debit === undefined) {
    if (purchase && !/invoice/.test(`${file} ${sheet.name}`.toLowerCase())) return "bills";
    return sales || !purchase ? "invoices" : "bills";
  }
  if (at.recv !== undefined && at.pay !== undefined) return "parties";
  if (at.debit !== undefined || at.credit !== undefined || at.group !== undefined) return "accounts";
  if (at.gstin !== undefined || at.email !== undefined || at.phone !== undefined || at.address !== undefined) {
    if (/vendor|supplier|creditor|payable/.test(ctx) && !/customer|debtor/.test(`${file} ${sheet.name}`.toLowerCase())) return "vendors";
    return "customers";
  }
  if (at.balance !== undefined) return "accounts";
  return "ignore";
}

// ── Build the picture ────────────────────────────────────────────────────────

const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const blankParty = (kind: "customer" | "vendor", name: string): MParty => ({ kind, name, gstin: "", pan: "", email: "", phone: "", address: "", city: "", state: "", pincode: "", balance: null });

export function analyse(files: { name: string; read: ReadResult }[], kinds: Record<string, FileKind> = {}) {
  const infos: FileInfo[] = [];
  const warnings: string[] = [];
  const accounts = new Map<string, MAccount>();
  const parties = new Map<string, MParty>();
  const docs = new Map<string, MDoc>();
  const partyGroup = new Map<string, "customer" | "vendor">(); // ledger name → which side (from Tally masters / a group column)
  const groupParent = new Map<string, string>();

  const addParty = (p: MParty) => {
    const k = `${p.kind}:${key(p.name)}`;
    const cur = parties.get(k);
    if (!cur) { parties.set(k, p); return; }
    for (const f of ["gstin", "pan", "email", "phone", "address", "city", "state", "pincode"] as const) if (!cur[f] && p[f]) cur[f] = p[f];
    if (p.balance !== null) cur.balance = p.balance;
  };
  const addAccount = (a: MAccount) => {
    const k = key(a.name), cur = accounts.get(k);
    if (!cur) { accounts.set(k, a); return; }
    if (!cur.code && a.code) cur.code = a.code;
    if (!cur.group && a.group) { cur.group = a.group; cur.chain = a.chain; }
    if (a.fromTb || !cur.fromTb) { cur.opening = a.opening; cur.fromTb = cur.fromTb || a.fromTb; }
  };
  const addDoc = (d: MDoc) => {
    const k = `${d.kind}:${key(d.party)}:${key(d.number)}`;
    const cur = docs.get(k);
    if (!cur) docs.set(k, d);
    else { cur.total = Math.max(cur.total, d.total); if (d.balance && !cur.balance) cur.balance = d.balance; }
  };
  const chainOf = (g: string) => { const out: string[] = []; let p = groupParent.get(key(g)); while (p && out.length < 12 && key(p) !== "primary") { out.push(p); p = groupParent.get(key(p)); } return out; };

  // Tally masters first, so trial-balance rows can be told apart (party, group or account)
  for (const [fi, f] of files.entries()) if (f.read.kind === "tally") {
    const t = f.read.tally;
    for (const g of t.groups) groupParent.set(key(g.name), g.parent);
    infos.push({ key: `${fi}:tally`, file: f.name, sheet: "Tally XML", kind: kinds[`${fi}:tally`] ?? "accounts", rows: t.ledgers.length + t.tb.length, columns: [`${t.groups.length} groups`, `${t.ledgers.length} ledgers`, t.tb.length ? `${t.tb.length} trial balance rows` : ""].filter(Boolean) });
    if ((kinds[`${fi}:tally`] ?? "accounts") === "ignore") continue;
    for (const l of t.ledgers) {
      const chain = [l.parent, ...chainOf(l.parent)];
      const m = mapAccount(l.name, l.parent, chain.slice(1));
      const opening = -(l.opening ?? 0); // Tally: debit is negative
      if (m.party) {
        partyGroup.set(key(l.name), m.party);
        addParty({ ...blankParty(m.party, l.name), gstin: l.gstin, pan: l.pan, email: l.email, phone: l.phone, address: l.address, state: l.state, pincode: l.pincode,
          balance: l.opening === null ? null : m.party === "customer" ? opening : -opening });
        for (const b of l.bills) {
          const amt = -b.amount; // debit (negative in Tally) = they owe us
          const bal = m.party === "customer" ? amt : -amt;
          if (bal > 0) addDoc({ kind: m.party === "customer" ? "invoice" : "bill", number: b.name, date: b.date, dueDate: b.date && b.creditDays ? addDays(b.date, b.creditDays) : "", party: l.name, total: bal, balance: bal });
        }
      } else addAccount({ name: l.name, code: "", group: l.parent, chain: chain.slice(1), opening, fromTb: false });
    }
    for (const r of t.tb) {
      if (GROUP_ROW.test(r.name.trim()) || groupParent.has(key(r.name))) continue;
      const side = partyGroup.get(key(r.name));
      const net = r.debit - r.credit;
      if (side) addParty({ ...blankParty(side, r.name), balance: side === "customer" ? net : -net });
      else addAccount({ name: r.name, code: "", group: "", chain: [], opening: net, fromTb: true });
    }
  }

  for (const [fi, f] of files.entries()) if (f.read.kind === "table") {
    for (const sheet of f.read.sheets) {
      const k = `${fi}:${sheet.name}`;
      const c = columns(sheet);
      const auto = c ? classify(f.name, sheet, c.at, c.names) : "ignore";
      const kind = kinds[k] ?? auto;
      const body = c ? sheet.rows.slice(c.header + 1).filter((r) => r.some((x) => x && x.trim())) : [];
      infos.push({ key: k, file: f.name, sheet: sheet.name, kind, rows: body.length, columns: c ? Object.entries(c.at).map(([fld, i]) => `${fld}: ${c.names[i!]}`) : [] });
      if (!c || kind === "ignore") continue;
      const at = c.at, g = (r: string[], fld: Field) => (at[fld] === undefined ? "" : String(r[at[fld]!] ?? "").trim());
      if (kind === "accounts") {
        const isTb = at.debit !== undefined || at.credit !== undefined;
        const rows = body.filter((r) => g(r, "name") && !/^(grand )?total\b/i.test(g(r, "name")));
        // A detailed trial balance repeats group totals as rows: drop them when real ledgers are there too
        const nonGroup = rows.filter((r) => !GROUP_ROW.test(g(r, "name")) && !groupParent.has(key(g(r, "name"))));
        const use = nonGroup.length ? nonGroup : rows;
        if (nonGroup.length < rows.length && nonGroup.length) warnings.push(`${f.name}: skipped ${rows.length - nonGroup.length} group total rows.`);
        for (const r of use) {
          const name = g(r, "name").replace(/\s+/g, " ");
          let net = 0;
          if (isTb) { const dr = Math.abs(amount(g(r, "debit"))?.v ?? 0), cr = Math.abs(amount(g(r, "credit"))?.v ?? 0); net = dr - cr; }
          else {
            const a = amount(g(r, "balance"));
            const mark = H(g(r, "drcr"));
            net = a ? (mark.startsWith("cr") || mark === "c" ? -Math.abs(a.v) : mark.startsWith("dr") || mark === "d" ? Math.abs(a.v) : a.side ? a.v : Number.NaN) : 0;
            if (Number.isNaN(net)) { // no Dr/Cr: positive means its natural side
              const m = mapAccount(name, g(r, "group"));
              net = (m.type === "asset" || m.type === "expense") ? a!.v : -a!.v;
            }
          }
          const group = g(r, "group");
          const m = mapAccount(name, group, chainOf(group));
          const side = m.party ?? partyGroup.get(key(name));
          if (side) {
            addParty({ ...blankParty(side, name), gstin: g(r, "gstin").toUpperCase(), pan: g(r, "pan").toUpperCase(), email: g(r, "email"), phone: g(r, "phone"), address: g(r, "address"), city: g(r, "city"), state: g(r, "state"), pincode: g(r, "pincode"),
              balance: side === "customer" ? net : -net });
          } else addAccount({ name, code: g(r, "code"), group, chain: chainOf(group), opening: net, fromTb: isTb || at.balance !== undefined });
        }
      } else if (kind === "customers" || kind === "vendors" || kind === "parties") {
        for (const r of body) {
          const name = (g(r, "name") || "").replace(/\s+/g, " ");
          if (!name || /^(grand )?total\b/i.test(name)) continue;
          const base = { gstin: g(r, "gstin").toUpperCase(), pan: g(r, "pan").toUpperCase(), email: g(r, "email"), phone: g(r, "phone"), address: g(r, "address"), city: g(r, "city"), state: g(r, "state"), pincode: g(r, "pincode") };
          if (kind === "parties") {
            const rec = amount(g(r, "recv"))?.v ?? 0, pay = amount(g(r, "pay"))?.v ?? 0;
            if (pay && !rec) addParty({ ...blankParty("vendor", name), ...base, balance: Math.abs(pay) });
            else addParty({ ...blankParty("customer", name), ...base, balance: rec ? Math.abs(rec) : null });
          } else {
            const side = kind === "customers" ? "customer" : "vendor";
            const a = amount(g(r, "balance") || g(r, "docBal"));
            let bal: number | null = a ? a.v : null;
            if (a?.side) bal = side === "customer" ? a.v : -a.v; // Dr/Cr given: Dr = they owe us
            addParty({ ...blankParty(side, name), ...base, balance: bal });
          }
        }
      } else if (kind === "invoices" || kind === "bills") {
        const partyCol = at.party ?? at.name;
        for (const r of body) {
          const number = g(r, "docNo"), party = partyCol === undefined ? "" : String(r[partyCol] ?? "").trim();
          if (!number || !party || /^(grand )?total\b/i.test(number)) continue;
          if (/draft|void|cancel|paid$/i.test(g(r, "status")) && !/partial/i.test(g(r, "status"))) continue;
          const total = Math.abs(amount(g(r, "total"))?.v ?? 0);
          const balRaw = amount(g(r, "docBal"));
          const balance = balRaw ? Math.abs(balRaw.v) : total;
          if (balance <= 0) continue;
          addDoc({ kind: kind === "invoices" ? "invoice" : "bill", number, date: date(g(r, "date")), dueDate: date(g(r, "due")), party: party.replace(/\s+/g, " "), total: Math.max(total, balance), balance });
          addParty(blankParty(kind === "invoices" ? "customer" : "vendor", party.replace(/\s+/g, " ")));
        }
      }
    }
  }

  // Parties named in a trial balance under a group we could only guess at: the party files decide
  for (const [k, a] of accounts) {
    const side = parties.has(`customer:${k}`) ? "customer" : parties.has(`vendor:${k}`) ? "vendor" : null;
    if (side && !a.group) {
      const p = parties.get(`${side}:${k}`)!;
      if (p.balance === null) p.balance = side === "customer" ? a.opening : -a.opening;
      accounts.delete(k);
    }
  }
  const data: MData = { accounts: [...accounts.values()], parties: [...parties.values()], docs: [...docs.values()] };
  if (!data.accounts.length && !data.parties.length && !data.docs.length) warnings.push("Nothing to import was found. Check that the files are the exports listed above.");
  return { files: infos, data, warnings };
}

function addDays(d: string, n: number) { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
