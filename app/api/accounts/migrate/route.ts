import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, safeMessage, tooBig } from "@/lib/accounts-api";
import { readFile } from "@/lib/migrate/read";
import { analyse, type MData } from "@/lib/migrate/normalize";
import { apply, check, history, plan, type PlanRow } from "@/lib/migrate/apply";
import { SOURCES, type FileKind, type SourceId } from "@/lib/migrate/sources";

const MAX_FILE = 25 * 1024 * 1024;

/** Past imports (to undo one). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ imports: history() });
}

/**
 * multipart (files, source, kinds?) → what was found and how it maps onto the books (nothing saved).
 * JSON { action: "check", data, rows } → totals for an edited mapping.
 * JSON { action: "import", data, rows, startDate, source } → does the import.
 */
export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const tb = tooBig(req, 12 * MAX_FILE, "The upload is too large (25 MB per file)");
    if (tb) return tb;
    const form = await req.formData().catch(() => null);
    if (!form) return bad("Couldn't read the upload");
    const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
    if (!files.length) return bad("Add the files you exported");
    if (files.length > 12) return bad("Up to 12 files at a time");
    let kinds: Record<string, FileKind> = {};
    try { kinds = JSON.parse(String(form.get("kinds") ?? "{}")); } catch { /* none */ }
    const read = [];
    for (const f of files) {
      if (f.size > MAX_FILE) return bad(`${f.name} is larger than 25 MB`);
      try { read.push({ name: f.name, read: readFile(f.name, Buffer.from(await f.arrayBuffer())) }); }
      catch (e) { return bad(safeMessage(e, `Couldn't read ${f.name}. Check it's the export the steps describe.`)); }
    }
    const a = analyse(read, kinds);
    return NextResponse.json({ ...a, ...plan(a.data) });
  }
  const b = await req.json().catch(() => ({}));
  const data = cleanData(b.data), rows = cleanRows(b.rows);
  if (!data || !rows) return bad("Upload the files again");
  if (b.action === "check") return NextResponse.json({ checks: check(data, rows) });
  if (b.action === "import") {
    const source = SOURCES.some((s) => s.id === b.source) ? (b.source as SourceId) : "other";
    const r = apply({ data, rows, startDate: String(b.startDate ?? ""), source }, auth.user.id);
    if ("error" in r) return bad(r.error);
    audit(auth.user.id, "accounts.import", `${source}: ${JSON.stringify(r.summary)}`.slice(0, 300));
    return NextResponse.json(r);
  }
  return bad("Unknown action");
}

// What comes back from the browser is checked again before it touches the books
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e14 ? Math.round(v) : 0);
function cleanData(d: unknown): MData | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown[]>;
  if (!Array.isArray(o.accounts) || !Array.isArray(o.parties) || !Array.isArray(o.docs)) return null;
  if (o.accounts.length > 20000 || o.parties.length > 50000 || o.docs.length > 100000) return null;
  return {
    accounts: o.accounts.map((x) => { const a = x as Record<string, unknown>; return { name: str(a.name, 120), code: str(a.code, 20), group: str(a.group, 120), chain: Array.isArray(a.chain) ? a.chain.slice(0, 12).map((c) => str(c, 120)) : [], opening: int(a.opening), fromTb: !!a.fromTb }; }).filter((a) => a.name),
    parties: o.parties.map((x) => { const p = x as Record<string, unknown>; return { kind: p.kind === "vendor" ? "vendor" as const : "customer" as const, name: str(p.name, 200), gstin: str(p.gstin, 15).toUpperCase(), pan: str(p.pan, 10).toUpperCase(), email: str(p.email, 160), phone: str(p.phone, 40), address: str(p.address, 400), city: str(p.city, 80), state: str(p.state, 60), pincode: str(p.pincode, 10), balance: p.balance === null || p.balance === undefined ? null : int(p.balance) }; }).filter((p) => p.name),
    docs: o.docs.map((x) => { const q = x as Record<string, unknown>; const dt = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v, 10)) ? str(v, 10) : ""); return { kind: q.kind === "bill" ? "bill" as const : "invoice" as const, number: str(q.number, 60), date: dt(q.date), dueDate: dt(q.dueDate), party: str(q.party, 200), total: Math.abs(int(q.total)), balance: Math.abs(int(q.balance)) }; }).filter((x) => x.number && x.party && x.balance > 0),
  };
}
function cleanRows(r: unknown): PlanRow[] | null {
  if (!Array.isArray(r) || r.length > 20000) return null;
  return r.map((x) => {
    const o = x as Record<string, unknown>, t = (o.target ?? {}) as Record<string, unknown>;
    const target: PlanRow["target"] = t.to === "account" ? { to: "account", id: str(t.id, 40) } : t.to === "customer" ? { to: "customer" } : t.to === "vendor" ? { to: "vendor" } : t.to === "skip" ? { to: "skip" }
      : { to: "new", type: str(t.type, 12) as "asset", sub: str(t.sub, 20) };
    return { key: str(o.key, 120).toLowerCase(), name: str(o.name, 120), group: str(o.group, 120), opening: int(o.opening), guessed: !!o.guessed, target };
  }).filter((x) => x.name);
}
