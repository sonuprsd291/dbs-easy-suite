import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { readSpreadsheet } from "@/lib/xlsx-read";
import { commit, preview, type CommitRow, type ImpType } from "@/lib/packs/bottling/import";
import { bad, isDate, requirePlant } from "@/lib/packs/bottling/access";
import { istToday } from "@/lib/packs/bottling/db";

const MAX = 10 * 1024 * 1024;
const TYPES: ImpType[] = ["sleeve", "cap", "box", "fg"];

/**
 * Opening balances from Excel. Owner and Plant Head.
 * multipart { file } → a preview (nothing saved).
 * JSON { date, rows: [{ type, plantId, brand, sizeMl, capType, perBox, qty }], suppliers: [name] } → creates what's missing and books opening stock.
 */
export async function POST(req: NextRequest) {
  const a = requirePlant(req, "setup");
  if ("error" in a) return a.error;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const f = (await req.formData().catch(() => null))?.get("file");
    if (!f || typeof f === "string") return bad("Choose the Excel file");
    if (f.size > MAX) return bad("The file is larger than 10 MB", 413);
    if (!/\.(xlsx|csv)$/i.test(f.name)) return bad("Use an .xlsx or .csv file (in Excel: File → Save as → Excel Workbook)");
    let sheets;
    try { sheets = readSpreadsheet(Buffer.from(await f.arrayBuffer()), f.name); } catch { return bad("Couldn't read this file. Save it again from Excel as .xlsx and retry."); }
    const p = preview(sheets);
    if ("error" in p) return bad(p.error);
    return NextResponse.json(p);
  }
  const b = (await req.json().catch(() => ({}))) as { date?: unknown; rows?: unknown; suppliers?: unknown };
  const date = isDate(b.date) && b.date <= istToday() ? b.date : null;
  if (!date) return bad("Choose the date of these balances (not in the future)");
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const rows: CommitRow[] = (Array.isArray(b.rows) ? (b.rows as Record<string, unknown>[]).slice(0, 2000) : []).map((r) => ({
    type: TYPES.includes(r.type as ImpType) ? (r.type as ImpType) : "sleeve", plantId: s(r.plantId, 40) ?? "", brand: s(r.brand, 80), sizeMl: n(r.sizeMl), capType: s(r.capType, 60), perBox: n(r.perBox), qty: Number(r.qty),
  }));
  if (!rows.length) return bad("Nothing to import");
  const r = commit({ date, rows, suppliers: Array.isArray(b.suppliers) ? b.suppliers.map(String).map((x) => x.slice(0, 160)) : [] }, a.user.id);
  if ("error" in r) return bad(r.error);
  audit(a.user.id, "bottling.import", `${r.lines} balances, ${r.made} new SKUs, ${r.suppliers} suppliers`);
  return NextResponse.json(r);
}
