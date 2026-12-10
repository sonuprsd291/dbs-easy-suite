import { NextRequest, NextResponse, connection } from "next/server";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { accounts, bills, vendors } from "@/lib/accounts-db";
import { aiConfigured, aiGenerate } from "@/lib/ai";
import { GST_RATES, GST_STATES, validGstin } from "@/lib/gst";

const MAX = 10 * 1024 * 1024;
const OK = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;

/** GET: is reading bills available (an AI key is set in Settings → AI)? */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ enabled: aiConfigured() });
}

type Raw = { vendorName?: unknown; vendorGstin?: unknown; billNo?: unknown; date?: unknown; dueDate?: unknown; placeOfSupply?: unknown; total?: unknown; lines?: unknown };
type RawLine = { description?: unknown; amount?: unknown; gstRate?: unknown; accountId?: unknown };
const str = (v: unknown, n = 160) => (typeof v === "string" ? v.trim().slice(0, n) : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? n : 0; };
const ymd = (v: unknown) => { const s = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
// The rates the expense form offers (and a bill accepts)
const RATES = GST_RATES.filter((r) => r <= 28);
const rate = (v: unknown) => { const n = num(v); return RATES.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), 0); };
function state(v: unknown): string {
  const s = str(v, 40).toLowerCase();
  if (!s) return "";
  if (/^\d{1,2}$/.test(s)) return GST_STATES.find((x) => x.code === s.padStart(2, "0"))?.code ?? "";
  return GST_STATES.find((x) => x.name.toLowerCase() === s.replace(/\band\b/, "&"))?.code ?? "";
}
function parse(text: string): Raw | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)) as Raw; } catch { return null; }
}

/** POST multipart "file" (photo or PDF of a purchase bill) → the details read from it, for the expense form. Nothing is saved. */
export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  if (auth.role === "viewer") return bad("You have view-only access to Accounts", 403);
  if (!aiConfigured()) return bad("Add an AI key in Settings → AI to read bills");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return bad("Choose a file");
  if (file.size > MAX) return bad("Files can be up to 10 MB");
  if (!OK.test(file.type)) return bad("Photos (JPG, PNG, HEIC) or PDF only");

  // Accounts a purchase line can go to (as in the form)
  const lineAccts = accounts.list().filter((a) => a.type === "expense" || (a.type === "asset" && ["fixed", "current"].includes(a.sub)));
  const prompt = `You read Indian purchase bills, tax invoices and receipts. Read the attached document and reply with JSON only, no other text:
{"vendorName": "the seller's business name", "vendorGstin": "seller's 15-character GSTIN or empty", "billNo": "invoice/bill number", "date": "YYYY-MM-DD", "dueDate": "YYYY-MM-DD or empty",
 "placeOfSupply": "2-digit GST state code of the place of supply, or empty", "total": grand total including GST as a number,
 "lines": [{"description": "item", "amount": value BEFORE GST for this line as a number (after any discount), "gstRate": GST % as a number (CGST+SGST combined, or IGST), "accountId": "best matching account id from the list"}]}
Rules: the seller is the business that issued the bill, not the buyer. Amounts in rupees, no symbols. If GST is not shown, gstRate is 0. If prices include GST, take the GST out. At most 20 lines; merge similar small items. Leave fields empty if you can't read them; don't guess.
Accounts (id: name):
${lineAccts.map((a) => `${a.id}: ${a.name}`).join("\n")}`;

  let raw: Raw | null;
  try {
    raw = parse(await aiGenerate(prompt, { files: [{ mime: file.type, data: Buffer.from(await file.arrayBuffer()) }], json: true, maxTokens: 4000 }));
  } catch (e) {
    return bad(e instanceof Error ? e.message : "The AI service didn't answer", 502);
  }
  if (!raw) return bad("Couldn't read that bill. Try a clearer photo.", 422);

  const gstin = str(raw.vendorGstin, 15).toUpperCase().replace(/\s/g, "");
  const vendorName = str(raw.vendorName);
  const vendor = (validGstin(gstin) && vendors.list().find((v) => v.gstin === gstin)) || (vendorName ? vendors.findByName(vendorName) : null) || null;
  // The account this vendor's last entry used, for lines the AI couldn't place
  let lastAccount = "";
  if (vendor) { const prev = bills.list({ vendorId: vendor.id, limit: 1 })[0]; lastAccount = prev?.items[0]?.accountId ?? ""; }
  const ids = new Set(lineAccts.map((a) => a.id));
  const lines = (Array.isArray(raw.lines) ? (raw.lines as RawLine[]) : []).slice(0, 20).map((l) => {
    const acc = str(l.accountId, 40);
    return { description: str(l.description, 300), amount: Math.round(num(l.amount) * 100) / 100, gstRate: rate(l.gstRate), accountId: lastAccount || (ids.has(acc) ? acc : "") };
  }).filter((l) => l.amount > 0 || l.description);

  return NextResponse.json({
    vendorId: vendor?.id ?? null, vendorName: vendor?.name ?? vendorName, vendorGstin: validGstin(gstin) ? gstin : vendor?.gstin ?? "",
    billNo: str(raw.billNo, 60), date: ymd(raw.date), dueDate: ymd(raw.dueDate), placeOfSupply: state(raw.placeOfSupply),
    total: Math.round(num(raw.total) * 100) / 100, lines,
  });
}
