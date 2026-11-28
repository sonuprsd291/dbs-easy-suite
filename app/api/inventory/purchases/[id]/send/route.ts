import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { vendors } from "@/lib/accounts-db";
import { getBrand } from "@/lib/config";
import { formatINR } from "@/lib/gst";
import { getSeller } from "@/lib/invoice-db";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import db from "@/lib/db";
import { purchases } from "@/lib/inventory-purchase";
import { bad, requireInventory } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Email the purchase order to the supplier (their email on file, or { to }) */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const po = purchases.get((await params).id);
  if (!po) return bad("Purchase order not found", 404);
  if (po.status === "draft" || po.status === "pending") return bad("Mark it as ordered (or get it approved) before sending");
  if (!isMailConfigured()) return bad("Set up email in Core settings → Email & push first");
  const b = (await req.json().catch(() => ({}))) as { to?: unknown };
  const to = (typeof b.to === "string" && b.to.trim()) || vendors.get(po.vendorId)?.email || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return bad("The supplier has no email address: add one, or type it in");
  const seller = getSeller();
  const name = seller.name || getBrand().name;
  const rows = po.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(l.name)}</td><td align="right">${l.qty}${l.unit ? " " + escapeHtml(l.unit) : ""}</td><td align="right">${formatINR(l.rate)}</td><td align="right">${l.gstRate}%</td><td align="right">${formatINR(Math.round(l.qty * l.rate))}</td></tr>`).join("");
  const terms = db.settings.get("inventory.poTerms") || "";
  const html = `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5">
    <p>Dear ${escapeHtml(po.vendorName)},</p><p>Please supply the following against our purchase order <b>${po.ref}</b> dated ${po.date}${po.expectedDate ? `, by ${po.expectedDate}` : ""}, delivered to ${escapeHtml(po.locationName)}.</p>
    <table cellpadding="6" style="border-collapse:collapse;border:1px solid #ddd"><tr style="background:#f5f5f5"><th>#</th><th align="left">Item</th><th>Qty</th><th>Rate</th><th>GST</th><th>Amount</th></tr>${rows}
    <tr><td colspan="5" align="right">GST</td><td align="right">${formatINR(po.tax)}</td></tr><tr><td colspan="5" align="right"><b>Total</b></td><td align="right"><b>${formatINR(po.total)}</b></td></tr></table>
    ${po.notes ? `<p>${escapeHtml(po.notes).replace(/\n/g, "<br>")}</p>` : ""}${terms ? `<p style="color:#555">${escapeHtml(terms).replace(/\n/g, "<br>")}</p>` : ""}
    <p>Regards,<br>${escapeHtml(auth.user.name)}<br>${escapeHtml(name)}${seller.gstin ? `<br>GSTIN ${escapeHtml(seller.gstin)}` : ""}${seller.phone ? `<br>${escapeHtml(seller.phone)}` : ""}</p></div>`;
  try {
    await sendMail({ to, subject: `Purchase order ${po.ref} from ${name}`, html, text: `Purchase order ${po.ref}: ${po.lines.map((l) => `${l.name} × ${l.qty}`).join(", ")}. Total ${formatINR(po.total)}.`, replyTo: seller.email || undefined });
  } catch (e) { return bad(`Couldn't send: ${e instanceof Error ? e.message : "email error"}`); }
  audit(auth.user.id, "inventory.po.email", `${po.ref} → ${to}`);
  return NextResponse.json({ ok: true, to });
}
