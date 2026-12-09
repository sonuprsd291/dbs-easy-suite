import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { requireInvoiceUser } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { getInvoiceAssets, getInvoiceDefaults, getSeller, INVOICE_SETTING_KEYS, peekNextNumber, setNextNumber } from "@/lib/invoice-db";
import { GST_STATES, stateFromGstin, validGstin } from "@/lib/gst";

/** Settings plus the next number of each series (shown in the forms) */
function defaultsOut() {
  const def = getInvoiceDefaults();
  return {
    ...def, nextInvoiceNumber: peekNextNumber("invoice").n, nextQuoteNumber: peekNextNumber("quote").n, nextInvoicePreview: peekNextNumber("invoice").number, nextQuotePreview: peekNextNumber("quote").number,
    ...(def.advances ? { nextProformaPreview: peekNextNumber("proforma").number, nextReceiptPreview: peekNextNumber("receipt").number } : {}),
  };
}

/** Business details printed on every document. Any user may read them (the form needs the state); only admins change them. */
export async function GET(req: NextRequest) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ seller: getSeller(), defaults: defaultsOut(), assets: getInvoiceAssets() });
}

export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const data: Record<string, string> = {};
  for (const key of INVOICE_SETTING_KEYS) {
    const short = key.replace(/^inv\./, "");
    if (body[short] === undefined) continue;
    const img = key === "inv.logo" || key === "inv.signature" || key === "inv.upiQr";
    const v = typeof body[short] === "boolean" ? (body[short] ? "1" : "0") : String(body[short]).trim().slice(0, img ? 600_000 : key === "inv.terms" || key === "inv.notes" || key === "inv.upiQrLink" || key === "inv.waText" || key === "inv.waTextQuote" ? 2000 : 300);
    if (img && v && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v)) return NextResponse.json({ error: "Logo, signature and QR code must be a PNG or JPG image under 400 KB" }, { status: 400 });
    if (key === "inv.upiQrLink" && v && !/^upi:\/\/pay\?\S*\bpa=[^&\s]+/i.test(v)) return NextResponse.json({ error: "That QR code isn't a UPI payment code" }, { status: 400 });
    data[key] = v;
  }
  if (data["inv.gstin"]) {
    data["inv.gstin"] = data["inv.gstin"].toUpperCase();
    if (!validGstin(data["inv.gstin"])) return NextResponse.json({ error: "GSTIN doesn't look right (15 characters, e.g. 27AAPFU0939F1ZV)" }, { status: 400 });
    if (!data["inv.state"]) data["inv.state"] = stateFromGstin(data["inv.gstin"]);
  }
  // Rule 46: invoice numbers are at most 16 characters (prefix + 2026-27/ + 4 digits)
  const style = (data["inv.numberStyle"] ?? getInvoiceDefaults().numberStyle) === "continuous" ? "continuous" : "fy";
  if (data["inv.numberStyle"] !== undefined) data["inv.numberStyle"] = style;
  const maxPrefix = style === "continuous" ? 10 : 4; // + 6 digits, or + 2026-27/ + 4 digits = 16
  const cur = getInvoiceDefaults();
  for (const [k, now] of [["inv.prefixInvoice", cur.prefixInvoice], ["inv.prefixQuote", cur.prefixQuote], ["inv.prefixProforma", cur.prefixProforma], ["inv.prefixReceipt", cur.prefixReceipt]]) {
    const v = data[k] ?? now;
    if (!new RegExp(`^[A-Za-z0-9/-]{0,${maxPrefix}}$`).test(v)) return NextResponse.json({ error: `Number prefixes can be up to ${maxPrefix} letters, numbers, “-” or “/” with this numbering (GST invoice numbers are at most 16 characters)` }, { status: 400 });
  }
  if (data["inv.state"] && !GST_STATES.some((s) => s.code === data["inv.state"])) return NextResponse.json({ error: "Unknown state" }, { status: 400 });
  for (const k of ["inv.dueDays", "inv.quoteDays"]) if (data[k] !== undefined && !/^\d{1,3}$/.test(data[k])) return NextResponse.json({ error: "Days must be a number" }, { status: 400 });
  if (data["inv.upi"] && !/^[\w.\-_]+@[\w.\-]+$/.test(data["inv.upi"])) return NextResponse.json({ error: "UPI ID looks like name@bank" }, { status: 400 });
  db.settings.setMany(data);
  // Carry on numbering from another app (e.g. the last Zoho invoice number + 1)
  for (const [k, type] of [["nextInvoiceNumber", "invoice"], ["nextQuoteNumber", "quote"]] as const) {
    if (body[k] === undefined || body[k] === "") continue;
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < 1 || n > 9_999_999) return NextResponse.json({ error: "Next number must be a whole number" }, { status: 400 });
    if (n !== peekNextNumber(type).n) {
      setNextNumber(type, n);
      // Numbers already used can't be given out again
      const now = peekNextNumber(type);
      if (now.n !== n) return NextResponse.json({ error: `${type === "invoice" ? "Invoices" : "Quotes"} up to ${now.n - 1} already exist, so the next number can't be lower than ${now.n}.` }, { status: 400 });
    }
  }
  audit(auth.user.id, "invoice.settings");
  return NextResponse.json({ seller: getSeller(), defaults: defaultsOut(), assets: getInvoiceAssets() });
}
