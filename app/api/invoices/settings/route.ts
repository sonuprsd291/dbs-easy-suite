import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { requireInvoiceUser } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { getInvoiceDefaults, getSeller, INVOICE_SETTING_KEYS } from "@/lib/invoice-db";
import { GST_STATES, stateFromGstin, validGstin } from "@/lib/gst";

/** Business details printed on every document. Any user may read them (the form needs the state); only admins change them. */
export async function GET(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ seller: getSeller(), defaults: getInvoiceDefaults() });
}

export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const data: Record<string, string> = {};
  for (const key of INVOICE_SETTING_KEYS) {
    const short = key.replace(/^inv\./, "");
    if (body[short] === undefined) continue;
    const v = typeof body[short] === "boolean" ? (body[short] ? "1" : "0") : String(body[short]).trim().slice(0, key === "inv.terms" || key === "inv.notes" ? 2000 : 300);
    data[key] = v;
  }
  if (data["inv.gstin"]) {
    data["inv.gstin"] = data["inv.gstin"].toUpperCase();
    if (!validGstin(data["inv.gstin"])) return NextResponse.json({ error: "GSTIN doesn't look right (15 characters, e.g. 27AAPFU0939F1ZV)" }, { status: 400 });
    if (!data["inv.state"]) data["inv.state"] = stateFromGstin(data["inv.gstin"]);
  }
  if (data["inv.state"] && !GST_STATES.some((s) => s.code === data["inv.state"])) return NextResponse.json({ error: "Unknown state" }, { status: 400 });
  for (const k of ["inv.dueDays", "inv.quoteDays"]) if (data[k] !== undefined && !/^\d{1,3}$/.test(data[k])) return NextResponse.json({ error: "Days must be a number" }, { status: 400 });
  if (data["inv.upi"] && !/^[\w.\-_]+@[\w.\-]+$/.test(data["inv.upi"])) return NextResponse.json({ error: "UPI ID looks like name@bank" }, { status: 400 });
  db.settings.setMany(data);
  audit(auth.user.id, "invoice.settings");
  return NextResponse.json({ seller: getSeller(), defaults: getInvoiceDefaults() });
}
