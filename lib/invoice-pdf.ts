/**
 * DBS Easy Invoice: A4 PDF for quotes and tax invoices.
 * Uses the DejaVu Sans fonts in /public/fonts because the standard PDF fonts have no ₹ sign.
 */
import path from "path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { amountInWords, formatINR, stateName } from "@/lib/gst";
import type { InvoiceFull } from "@/lib/invoice-db";

const FONT = path.join(process.cwd(), "public", "fonts", "DejaVuSans.ttf");
const BOLD = path.join(process.cwd(), "public", "fonts", "DejaVuSans-Bold.ttf");

const INK = "#1f2937", MUTED = "#6b7280", LINE = "#e5e7eb";
const money = (p: number) => formatINR(p);
const fmtDate = (s: string | null) => (s ? new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");
const qtyText = (n: number) => String(Math.round(n * 1000) / 1000);

export function upiLink(inv: Pick<InvoiceFull, "seller" | "number" | "total" | "paid">): string | null {
  const upi = inv.seller.upi?.trim();
  if (!upi || !/^[\w.\-_]+@[\w.\-]+$/.test(upi)) return null;
  const due = Math.max(0, inv.total - inv.paid);
  if (!due) return null;
  const q = new URLSearchParams({ pa: upi, pn: inv.seller.name || "Payee", am: (due / 100).toFixed(2), cu: "INR", tn: inv.number });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

export async function renderInvoicePdf(inv: InvoiceFull, opts: { color?: string } = {}): Promise<Buffer> {
  const color = /^#[0-9a-fA-F]{6}$/.test(opts.color ?? "") ? (opts.color as string) : "#4f46e5";
  const isQuote = inv.type === "quote";
  const s = inv.seller;
  const gstOn = s.registered && inv.taxMode !== "none";
  const intra = inv.taxMode === "intra";
  const title = isQuote ? "QUOTATION" : gstOn ? "TAX INVOICE" : "INVOICE";

  const doc = new PDFDocument({ size: "A4", margin: 40, font: FONT, info: { Title: `${title} ${inv.number}`, Author: s.name || "DBS Easy Invoice" } });
  doc.registerFont("R", FONT);
  doc.registerFont("B", BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

  const L = 40, R = doc.page.width - 40, W = R - L, BOTTOM = doc.page.height - 60;
  const t = (txt: string, x: number, y: number, o: { w?: number; align?: "left" | "right" | "center"; size?: number; bold?: boolean; color?: string } = {}) => {
    doc.font(o.bold ? "B" : "R").fontSize(o.size ?? 9).fillColor(o.color ?? INK).text(txt, x, y, { width: o.w, align: o.align ?? "left", lineBreak: o.w !== undefined });
  };
  const h = (txt: string, w: number, size = 9, bold = false) => { doc.font(bold ? "B" : "R").fontSize(size); return doc.heightOfString(txt || " ", { width: w }); };

  // ── Header
  doc.rect(L, 36, W, 3).fill(color);
  let y = 52;
  t(s.name || "Your business", L, y, { size: 16, bold: true, w: W * 0.6 });
  y += 22;
  const sellerLines = [s.address, s.gstin && `GSTIN: ${s.gstin}`, s.pan && `PAN: ${s.pan}`, [s.phone, s.email].filter(Boolean).join("  ·  ")].filter(Boolean) as string[];
  const sellerText = sellerLines.join("\n");
  t(sellerText, L, y, { size: 8.5, color: MUTED, w: W * 0.55 });
  const sellerH = h(sellerText, W * 0.55, 8.5);

  t(title, R - 200, 52, { size: 16, bold: true, color, w: 200, align: "right" });
  const meta: [string, string][] = [[isQuote ? "Quote no." : "Invoice no.", inv.number], ["Date", fmtDate(inv.issueDate)]];
  if (inv.dueDate) meta.push([isQuote ? "Valid until" : "Due date", fmtDate(inv.dueDate)]);
  let my = 76;
  for (const [k, v] of meta) { t(k, R - 200, my, { size: 8.5, color: MUTED, w: 80 }); t(v, R - 118, my, { size: 9, bold: true, w: 118, align: "right" }); my += 14; }

  y = Math.max(y + sellerH, my) + 14;
  doc.moveTo(L, y).lineTo(R, y).strokeColor(LINE).lineWidth(1).stroke();
  y += 10;

  // ── Bill to
  t("BILL TO", L, y, { size: 7.5, bold: true, color: MUTED });
  y += 12;
  t(inv.customerName, L, y, { size: 10.5, bold: true, w: W * 0.55 });
  y += 15;
  const cust = [inv.customerAddress, inv.customerGstin && `GSTIN: ${inv.customerGstin}`, [inv.customerPhone, inv.customerEmail].filter(Boolean).join("  ·  ")].filter(Boolean) as string[];
  if (cust.length) { const ct = cust.join("\n"); t(ct, L, y, { size: 8.5, color: MUTED, w: W * 0.55 }); y += h(ct, W * 0.55, 8.5); }
  if (gstOn && inv.placeOfSupply) {
    t("Place of supply", R - 200, y - 14, { size: 8, color: MUTED, w: 200, align: "right" });
    t(`${stateName(inv.placeOfSupply)} (${inv.placeOfSupply})`, R - 200, y - 3, { size: 9, bold: true, w: 200, align: "right" });
  }
  y += 14;

  // ── Items table
  const cols = gstOn
    ? { n: 22, d: 0, hsn: 52, q: 62, r: 62, g: 34, a: 70 }
    : { n: 22, d: 0, hsn: 0, q: 66, r: 70, g: 0, a: 80 };
  cols.d = W - (cols.n + cols.hsn + cols.q + cols.r + cols.g + cols.a);
  const x = { n: L, d: L + cols.n, hsn: L + cols.n + cols.d, q: L + cols.n + cols.d + cols.hsn, r: L + cols.n + cols.d + cols.hsn + cols.q, g: L + cols.n + cols.d + cols.hsn + cols.q + cols.r, a: R - cols.a };

  const header = () => {
    doc.rect(L, y, W, 20).fill(color);
    const hy = y + 6;
    t("#", x.n + 4, hy, { size: 8, bold: true, color: "#fff" });
    t("Item", x.d, hy, { size: 8, bold: true, color: "#fff" });
    if (gstOn) t("HSN/SAC", x.hsn, hy, { size: 8, bold: true, color: "#fff", w: cols.hsn, align: "center" });
    t("Qty", x.q, hy, { size: 8, bold: true, color: "#fff", w: cols.q - 4, align: "right" });
    t("Rate", x.r, hy, { size: 8, bold: true, color: "#fff", w: cols.r - 4, align: "right" });
    if (gstOn) t("GST", x.g, hy, { size: 8, bold: true, color: "#fff", w: cols.g - 2, align: "right" });
    t("Amount", x.a, hy, { size: 8, bold: true, color: "#fff", w: cols.a - 6, align: "right" });
    y += 20;
  };
  header();

  inv.items.forEach((it, i) => {
    const gross = Math.round(it.qty * it.rate);
    const disc = Math.round((gross * (it.discountPct || 0)) / 100);
    const taxable = gross - disc;
    const descH = h(it.description, cols.d - 6, 9, true);
    const rowH = Math.max(22, descH + (it.discountPct ? 12 : 0) + 10);
    if (y + rowH > BOTTOM - 120) { doc.addPage(); y = 50; header(); }
    t(String(i + 1), x.n + 4, y + 6, { size: 8.5, color: MUTED });
    t(it.description, x.d, y + 5, { size: 9, bold: true, w: cols.d - 6 });
    if (it.discountPct) t(`${it.discountPct}% discount (−${money(disc)})`, x.d, y + 5 + descH + 1, { size: 7.5, color: MUTED, w: cols.d - 6 });
    if (gstOn) t(it.hsn || "", x.hsn, y + 6, { size: 8.5, w: cols.hsn, align: "center", color: MUTED });
    t(`${qtyText(it.qty)}${it.unit ? " " + it.unit : ""}`, x.q, y + 6, { size: 8.5, w: cols.q - 4, align: "right" });
    t(money(it.rate), x.r, y + 6, { size: 8.5, w: cols.r - 4, align: "right" });
    if (gstOn) t(`${it.gstRate}%`, x.g, y + 6, { size: 8.5, w: cols.g - 2, align: "right" });
    t(money(taxable), x.a, y + 6, { size: 8.5, bold: true, w: cols.a - 6, align: "right" });
    y += rowH;
    doc.moveTo(L, y).lineTo(R, y).strokeColor(LINE).lineWidth(0.5).stroke();
  });

  // ── Totals
  if (y > BOTTOM - 200) { doc.addPage(); y = 50; }
  y += 10;
  const tx = R - 230;
  const row = (label: string, value: string, bold = false, big = false) => {
    t(label, tx, y, { size: big ? 10.5 : 9, bold, w: 130, color: bold ? INK : MUTED });
    t(value, tx + 100, y, { size: big ? 10.5 : 9, bold, w: 130, align: "right" });
    y += big ? 20 : 15;
  };
  const totalsTop = y;
  row("Subtotal", money(inv.subtotal));
  if (inv.discount) row("Discount", "−" + money(inv.discount));
  if (gstOn) {
    row("Taxable value", money(inv.taxable));
    if (intra) { row("CGST", money(inv.cgst)); row("SGST", money(inv.sgst)); } else row("IGST", money(inv.igst));
  }
  if (inv.roundOff) row("Round off", (inv.roundOff < 0 ? "−" : "") + money(Math.abs(inv.roundOff)));
  doc.moveTo(tx, y).lineTo(R, y).strokeColor(color).lineWidth(1).stroke();
  y += 6;
  row("Total", money(inv.total), true, true);
  if (!isQuote && inv.paid > 0) { row("Paid", "−" + money(inv.paid)); row("Balance due", money(Math.max(0, inv.total - inv.paid)), true); }

  const words = amountInWords(inv.total);
  t("AMOUNT IN WORDS", L, totalsTop, { size: 7.5, bold: true, color: MUTED });
  t(words, L, totalsTop + 12, { size: 8.5, bold: true, w: tx - L - 20 });

  // ── HSN-wise tax summary
  if (gstOn) {
    const rows = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
    for (const it of inv.items) {
      const gross = Math.round(it.qty * it.rate), taxable = gross - Math.round((gross * (it.discountPct || 0)) / 100);
      const tax = Math.round((taxable * it.gstRate) / 100);
      const cg = intra ? Math.floor(tax / 2) : 0, sg = intra ? tax - cg : 0, ig = intra ? 0 : tax;
      const k = `${it.hsn ?? ""}|${it.gstRate}`;
      const r = rows.get(k) ?? { hsn: it.hsn ?? "", rate: it.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      r.taxable += taxable; r.cgst += cg; r.sgst += sg; r.igst += ig; rows.set(k, r);
    }
    y = Math.max(y, doc.y) + 8;
    if (y + 40 + rows.size * 14 > BOTTOM - 90) { doc.addPage(); y = 50; }
    t("TAX SUMMARY", L, y, { size: 7.5, bold: true, color: MUTED });
    y += 12;
    const cw = intra ? [80, 70, 80, 70, 70] : [90, 80, 110, 0, 0];
    const heads = intra ? ["HSN/SAC", "Rate", "Taxable", "CGST", "SGST"] : ["HSN/SAC", "Rate", "Taxable", "IGST"];
    let cx = L;
    heads.forEach((hd, i) => { t(hd, cx, y, { size: 7.5, bold: true, color: MUTED, w: cw[i] || 80, align: i === 0 ? "left" : "right" }); cx += (cw[i] || 80); });
    y += 12;
    for (const r of rows.values()) {
      const vals = intra ? [r.hsn || "-", `${r.rate}%`, money(r.taxable), money(r.cgst), money(r.sgst)] : [r.hsn || "-", `${r.rate}%`, money(r.taxable), money(r.igst)];
      cx = L;
      vals.forEach((v, i) => { t(v, cx, y, { size: 8, w: cw[i] || 80, align: i === 0 ? "left" : "right" }); cx += (cw[i] || 80); });
      y += 13;
    }
  }

  // ── Payment details + QR, notes
  y = Math.max(y, doc.y) + 12;
  const bank = [s.bankName && `Bank: ${s.bankName}`, s.accountName && `A/c name: ${s.accountName}`, s.accountNo && `A/c no: ${s.accountNo}`, s.ifsc && `IFSC: ${s.ifsc}`, s.upi && `UPI: ${s.upi}`].filter(Boolean) as string[];
  const blockH = Math.max(bank.length ? bank.length * 12 + 16 : 0, 0);
  const link = isQuote ? null : upiLink(inv);
  const qr = link ? await QRCode.toBuffer(link, { margin: 0, width: 220 }) : null;
  const needed = Math.max(blockH, qr ? 84 : 0) + 10 + (inv.notes ? h(inv.notes, W, 8.5) + 18 : 0) + (inv.terms ? h(inv.terms, W, 8) + 18 : 0) + 30;
  if (y + needed > doc.page.height - 40) { doc.addPage(); y = 50; }

  if (!isQuote && (bank.length || qr)) {
    t("PAYMENT DETAILS", L, y, { size: 7.5, bold: true, color: MUTED });
    if (bank.length) t(bank.join("\n"), L, y + 13, { size: 8.5, w: W - 110 });
    if (qr) {
      doc.image(qr, R - 72, y, { width: 72, height: 72 });
      t("Scan to pay with any UPI app", R - 120, y + 74, { size: 7, color: MUTED, w: 120, align: "right" });
    }
    y += Math.max(bank.length ? bank.length * 12 + 16 : 0, qr ? 90 : 0);
  }
  if (inv.notes) {
    t("NOTES", L, y, { size: 7.5, bold: true, color: MUTED }); y += 11;
    t(inv.notes, L, y, { size: 8.5, w: W }); y += h(inv.notes, W, 8.5) + 8;
  }
  if (inv.terms) {
    t("TERMS & CONDITIONS", L, y, { size: 7.5, bold: true, color: MUTED }); y += 11;
    t(inv.terms, L, y, { size: 8, color: MUTED, w: W }); y += h(inv.terms, W, 8) + 8;
  }
  doc.page.margins.bottom = 0; // text below the bottom margin would otherwise start a blank page
  t("This is a computer-generated document.", L, doc.page.height - 36, { size: 7, color: MUTED, w: W, align: "center" });

  doc.end();
  return done;
}
