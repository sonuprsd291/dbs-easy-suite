/**
 * DBS Easy Invoice: A4 PDF for quotes and tax invoices, laid out like the on-screen document
 * (components/invoices/invoice-document.tsx) with every CGST Rule 46 particular:
 * seller GSTIN and state, title (Tax Invoice / Bill of Supply), serial number and date, buyer and
 * delivery address, place of supply, reverse charge, HSN/SAC, per-line CGST/SGST or IGST, totals in
 * words, HSN-wise summary, signature, and the IRN with its signed QR code for e-invoices.
 * Uses the DejaVu Sans fonts in /public/fonts because the standard PDF fonts have no ₹ sign.
 */
import path from "path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { amountInWords, calcLine, formatINR, stateName } from "@/lib/gst";
import { getInvoiceAssets, type InvoiceFull } from "@/lib/invoice-db";
import { upiLink, upiPayee } from "@/lib/upi";
import { cleanUnit } from "@/lib/units";
import { invoiceExtras } from "@/lib/packs/hooks";

export { upiLink } from "@/lib/upi";

const FONT = path.join(process.cwd(), "public", "fonts", "DejaVuSans.ttf");
const BOLD = path.join(process.cwd(), "public", "fonts", "DejaVuSans-Bold.ttf");

const INK = "#0f172a", BODY = "#334155", MUTED = "#64748b", LINE = "#e2e8f0", HEAD = "#334155";
const money = (p: number) => formatINR(p);
const fmtDate = (s: string | null) => (s ? new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");
const qtyText = (n: number) => String(Math.round(n * 1000) / 1000);
const dataImage = (u: string) => { const m = u.match(/^data:image\/(png|jpeg);base64,(.+)$/); return m ? Buffer.from(m[2], "base64") : null; };

export async function renderInvoicePdf(inv: InvoiceFull, opts: { color?: string } = {}): Promise<Buffer> {
  const accent = /^#[0-9a-fA-F]{6}$/.test(opts.color ?? "") ? (opts.color as string) : "#2563eb";
  const isQuote = inv.type === "quote";
  const isProforma = inv.type === "proforma", isReceipt = inv.type === "receipt";
  const s = inv.seller;
  const gstOn = !!s.registered && inv.taxMode !== "none";
  const intra = inv.taxMode === "intra";
  const title = isQuote ? "QUOTATION" : isProforma ? "PROFORMA INVOICE" : isReceipt ? "RECEIPT VOUCHER" : gstOn && s.gstin ? "TAX INVOICE" : s.gstin ? "BILL OF SUPPLY" : "INVOICE";
  const assets = getInvoiceAssets();
  const logo = assets.logo ? dataImage(assets.logo) : null;
  const sign = s.stamp ? dataImage(s.stamp) : assets.signature ? dataImage(assets.signature) : null;
  const due = Math.max(0, inv.total - inv.paid);

  const doc = new PDFDocument({ size: "A4", margin: 36, bufferPages: true, font: FONT, info: { Title: `${title} ${inv.number}`, Author: s.name || "DBS Easy Invoice" } });
  doc.registerFont("R", FONT);
  doc.registerFont("B", BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

  const L = 36, R = doc.page.width - 36, W = R - L, BOTTOM = doc.page.height - 48;
  // One line pitch everywhere (font size × 1.45), so stacked lines and side-by-side columns share a rhythm
  const GAP = (size: number) => size * 0.28;
  const t = (txt: string, x: number, y: number, o: { w?: number; align?: "left" | "right" | "center"; size?: number; bold?: boolean; color?: string } = {}) => {
    const size = o.size ?? 8.5;
    doc.font(o.bold ? "B" : "R").fontSize(size).fillColor(o.color ?? BODY).text(txt, x, y, { width: o.w, align: o.align ?? "left", lineBreak: o.w !== undefined, lineGap: GAP(size) });
  };
  const h = (txt: string, w: number, size = 8.5, bold = false) => { doc.font(bold ? "B" : "R").fontSize(size); return doc.heightOfString(txt || " ", { width: w, lineGap: GAP(size) }); };
  const SECTION = 14; // space above and below every divider
  const label = (txt: string, x: number, y: number, w?: number, align: "left" | "right" = "left") => t(txt.toUpperCase(), x, y, { size: 6.8, bold: true, color: MUTED, w, align });
  const rule = (y: number, color = LINE, x1 = L, x2 = R, width = 0.7) => doc.moveTo(x1, y).lineTo(x2, y).strokeColor(color).lineWidth(width).stroke();
  const newPage = () => { doc.addPage(); return 40; };

  // ── Header: seller on the left, title and balance on the right
  doc.rect(L, 28, W, 3).fill(accent);
  let y = 44;
  let sx = L;
  let logoH = 0;
  if (logo) {
    try {
      // Place the name right after the logo as drawn, not after a fixed box
      const img = (doc as unknown as { openImage: (b: Buffer) => { width: number; height: number } }).openImage(logo);
      const k = Math.min(110 / img.width, 48 / img.height);
      doc.image(logo, L, y, { width: img.width * k, height: img.height * k });
      sx = L + img.width * k + 14; logoH = img.height * k;
    } catch { /* unreadable image */ }
  }
  const sw = W * 0.58 - (sx - L);
  t(s.name || "Your business", sx, y, { size: 13, bold: true, color: INK, w: sw });
  let sy = y + h(s.name || "Your business", sw, 13, true) + 1;
  const sellerLines = [s.tagline, s.address, s.state && `State: ${stateName(s.state)} (${s.state})`, s.gstin && `GSTIN: ${s.gstin}${s.pan ? `   PAN: ${s.pan}` : ""}`, [s.phone, s.email].filter(Boolean).join("  ·  "), s.website].filter(Boolean) as string[];
  const st = sellerLines.join("\n");
  t(st, sx, sy, { size: 8, w: sw });
  sy += h(st, sw, 8);

  t(title, R - 220, y - 2, { size: 19, color: accent, w: 220, align: "right" });
  t(`# ${inv.number}`, R - 220, y + 24, { size: 9.5, bold: true, color: INK, w: 220, align: "right" });
  let ry = y + 40;
  if (!isQuote && inv.status !== "cancelled") {
    label(isReceipt ? "Advance received" : isProforma ? "Amount payable" : "Balance due", R - 220, ry, 220, "right");
    t(money(isReceipt ? inv.total : due), R - 220, ry + 9, { size: 12, bold: true, color: INK, w: 220, align: "right" });
    ry += 28;
  }
  if (inv.status === "cancelled") { t("CANCELLED", R - 220, ry, { size: 10, bold: true, color: "#dc2626", w: 220, align: "right" }); ry += 16; }
  y = Math.max(sy, ry, y + logoH) + SECTION;
  rule(y); y += SECTION;

  // ── Bill to / ship to / details
  const meta: [string, string][] = [[isQuote ? "Quote date" : isProforma ? "Proforma date" : isReceipt ? "Receipt date" : "Invoice date", fmtDate(inv.issueDate)]];
  if (inv.dueDate && !isReceipt) {
    const n = Math.round((Date.parse(inv.dueDate) - Date.parse(inv.issueDate)) / 864e5);
    if (isQuote || isProforma) meta.push(["Valid until", fmtDate(inv.dueDate)]);
    else meta.push(["Terms", n <= 0 ? "Due on receipt" : `Net ${n}`], ["Due date", fmtDate(inv.dueDate)]);
  }
  if (inv.poNumber) meta.push(["P.O. number", inv.poNumber]);
  if (inv.placeOfSupply) meta.push(["Place of supply", `${stateName(inv.placeOfSupply)} (${inv.placeOfSupply})`]);
  if (!isQuote && !isProforma && gstOn) meta.push(["Reverse charge", inv.reverseCharge ? "Yes" : "No"]);
  const got = isReceipt ? inv.payments[0] : undefined;
  if (got) meta.push(["Received on", fmtDate(got.paidOn)], ...(got.method ? [["Mode", `${got.method}${got.reference ? ` · ${got.reference}` : ""}`] as [string, string]] : []));
  if (!isQuote && !isProforma && !isReceipt && inv.status !== "draft" && inv.status !== "cancelled") meta.push(["Status", due > 0 ? `Outstanding ${money(due)}` : "Paid"]);
  const metaW = 190, colW = inv.shipTo ? (W - metaW - 20) / 2 - 8 : W - metaW - 20;
  const partyBlock = (heading: string, x: number, lines: string[]) => {
    label(heading, x, y, colW);
    t(inv.customerName, x, y + 12, { size: 9.5, bold: true, color: INK, w: colW });
    const body = lines.filter(Boolean).join("\n");
    const top = y + 12 + h(inv.customerName, colW, 9.5, true) + 1;
    if (body) t(body, x, top, { size: 8, w: colW });
    return top + (body ? h(body, colW, 8) : 0);
  };
  const billEnd = partyBlock("Bill to", L, [inv.customerAddress ?? "", inv.customerGstin ? `GSTIN: ${inv.customerGstin}` : "",
    !inv.customerGstin && inv.placeOfSupply && gstOn ? `State: ${stateName(inv.placeOfSupply)} (${inv.placeOfSupply})` : "", [inv.customerPhone, inv.customerEmail].filter(Boolean).join("  ·  ")]);
  const shipEnd = inv.shipTo ? partyBlock("Ship to", L + colW + 16, [inv.shipTo]) : y;
  let my = y;
  const mx = R - metaW;
  for (const [k, v] of meta) { t(k, mx, my, { size: 8, color: MUTED, w: 82 }); t(v, mx + 82, my, { size: 8, bold: true, color: INK, w: metaW - 82, align: "right" }); my += 13; }
  y = Math.max(billEnd, shipEnd, my) + SECTION;

  // ── What a pack adds, e.g. the devices repaired
  const ex = invoiceExtras(inv);
  if (ex) {
    label(ex.title, L, y); y += 12;
    const n = ex.head.length, first = 18, rest = (W - first) / (n - 1);
    const colX = (i: number) => (i === 0 ? L : L + first + (i - 1) * rest), colW2 = (i: number) => (i === 0 ? first : rest) - 6;
    doc.rect(L, y, W, 16).fill("#f8fafc"); rule(y); rule(y + 16);
    ex.head.forEach((hd, i) => t(hd.toUpperCase(), colX(i) + 4, y + 4.5, { size: 6.8, bold: true, color: MUTED, w: colW2(i) }));
    y += 16;
    for (const r of ex.rows) {
      const rh = Math.max(...r.map((c, i) => h(c, colW2(i), 8))) + 10;
      if (y + rh > BOTTOM - 40) y = newPage();
      r.forEach((c, i) => t(c, colX(i) + 4, y + 5, { size: 8, color: i === 1 ? INK : BODY, w: colW2(i) }));
      y += rh; rule(y);
    }
    y += 8;
    const fw = W / 2;
    ex.facts.forEach(([k, v], i) => {
      const fx = L + (i % 2) * fw;
      t(k, fx, y, { size: 8, color: MUTED, w: 70 }); t(v, fx + 72, y, { size: 8, bold: true, color: INK, w: fw - 80 });
      if (i % 2 === 1 || i === ex.facts.length - 1) y += 13;
    });
    y += SECTION - 4;
  }

  // ── Items
  const cw = { n: 18, hsn: gstOn ? 50 : 0, q: 48, r: 64, tax: gstOn ? (intra ? 116 : 70) : 0, a: 70, d: 0 };
  cw.d = W - (cw.n + cw.hsn + cw.q + cw.r + cw.tax + cw.a);
  const cx = { n: L, d: L + cw.n, hsn: L + cw.n + cw.d, q: L + cw.n + cw.d + cw.hsn, r: L + cw.n + cw.d + cw.hsn + cw.q, tax: L + cw.n + cw.d + cw.hsn + cw.q + cw.r, a: R - cw.a };
  const header = () => {
    doc.rect(L, y, W, 20).fill(HEAD);
    const hy = y + 6, o = { size: 7, bold: true, color: "#ffffff" };
    t("#", cx.n + 4, hy, o);
    t("ITEM & DESCRIPTION", cx.d + 2, hy, o);
    if (gstOn) t("HSN/SAC", cx.hsn, hy, { ...o, w: cw.hsn, align: "center" });
    t("QTY", cx.q, hy, { ...o, w: cw.q - 4, align: "right" });
    t("RATE", cx.r, hy, { ...o, w: cw.r - 4, align: "right" });
    if (gstOn && intra) { t("CGST", cx.tax, hy, { ...o, w: cw.tax / 2 - 4, align: "right" }); t("SGST", cx.tax + cw.tax / 2, hy, { ...o, w: cw.tax / 2 - 4, align: "right" }); }
    if (gstOn && !intra) t("IGST", cx.tax, hy, { ...o, w: cw.tax - 4, align: "right" });
    t("AMOUNT", cx.a, hy, { ...o, w: cw.a - 4, align: "right" });
    y += 20;
  };
  header();
  const lines = inv.items.map((it) => ({ it, c: calcLine(it, inv.taxMode) }));
  lines.forEach(({ it, c }, i) => {
    const descH = h(it.description, cw.d - 6, 8.5, true) + (c.discount ? 10 : 0);
    const rowH = Math.max(gstOn ? 30 : 24, descH + 14); // 7pt above and below the text
    if (y + rowH > BOTTOM - 20) { y = newPage(); header(); }
    t(String(i + 1), cx.n + 4, y + 7, { size: 8, color: MUTED });
    t(it.description, cx.d + 2, y + 7, { size: 8.5, bold: true, color: INK, w: cw.d - 6 });
    if (c.discount) t(`Discount ${it.discountPct}% (−${money(c.discount)})`, cx.d + 2, y + 7 + h(it.description, cw.d - 6, 8.5, true), { size: 7, color: MUTED, w: cw.d - 6 });
    if (gstOn) t(it.hsn || "–", cx.hsn, y + 7, { size: 8, w: cw.hsn, align: "center" });
    t(`${qtyText(it.qty)}${cleanUnit(it.unit) ? " " + it.unit : ""}`, cx.q, y + 7, { size: 8, w: cw.q - 4, align: "right" });
    t(money(it.rate), cx.r, y + 7, { size: 8, w: cw.r - 4, align: "right" });
    if (gstOn && intra) {
      t(money(c.cgst), cx.tax, y + 7, { size: 8, w: cw.tax / 2 - 4, align: "right" }); t(`${it.gstRate / 2}%`, cx.tax, y + 18, { size: 6.8, color: MUTED, w: cw.tax / 2 - 4, align: "right" });
      t(money(c.sgst), cx.tax + cw.tax / 2, y + 7, { size: 8, w: cw.tax / 2 - 4, align: "right" }); t(`${it.gstRate / 2}%`, cx.tax + cw.tax / 2, y + 18, { size: 6.8, color: MUTED, w: cw.tax / 2 - 4, align: "right" });
    }
    if (gstOn && !intra) { t(money(c.igst), cx.tax, y + 7, { size: 8, w: cw.tax - 4, align: "right" }); t(`${it.gstRate}%`, cx.tax, y + 18, { size: 6.8, color: MUTED, w: cw.tax - 4, align: "right" }); }
    t(money(c.taxable), cx.a, y + 7, { size: 8.5, bold: true, color: INK, w: cw.a - 4, align: "right" });
    y += rowH;
    rule(y);
  });

  // ── Totals (right) and words / notes (left)
  const rows: [string, string, "n" | "b" | "red"][] = [["Sub total", money(inv.subtotal), "n"]];
  if (inv.discount) rows.push(["Discount", "−" + money(inv.discount), "n"]);
  const byRate = new Map<number, { cgst: number; sgst: number; igst: number }>();
  for (const { it, c } of lines) { const r = byRate.get(it.gstRate) ?? { cgst: 0, sgst: 0, igst: 0 }; r.cgst += c.cgst; r.sgst += c.sgst; r.igst += c.igst; byRate.set(it.gstRate, r); }
  if (gstOn) {
    if (inv.discount || byRate.size > 1) rows.push(["Taxable value", money(inv.taxable), "n"]);
    for (const [rate, r] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
      if (!rate) continue;
      if (intra) rows.push([`CGST (${rate / 2}%)`, money(r.cgst), "n"], [`SGST (${rate / 2}%)`, money(r.sgst), "n"]);
      else rows.push([`IGST (${rate}%)`, money(r.igst), "n"]);
    }
  }
  if (inv.roundOff) rows.push(["Rounding", (inv.roundOff < 0 ? "−" : "+") + money(Math.abs(inv.roundOff)), "n"]);
  const notesW = W - 250;
  const leftH = 26 + h(amountInWords(inv.total), notesW, 8.5, true) + (inv.notes ? h(inv.notes, notesW, 8) + 22 : 0);
  if (y + Math.max(rows.length * 14 + 60, leftH) > BOTTOM) y = newPage();
  y += SECTION;
  const top = y, tx = R - 230;
  for (const [k, v, kind] of rows) { t(k, tx, y, { size: 8.5, color: MUTED, w: 130 }); t(v, tx + 100, y, { size: 8.5, color: kind === "red" ? "#dc2626" : INK, w: 130, align: "right" }); y += 15; }
  rule(y + 1, "#94a3b8", tx, R, 0.8); y += 8;
  t("Total", tx, y, { size: 10.5, bold: true, color: INK, w: 130 }); t(money(inv.total), tx + 100, y, { size: 10.5, bold: true, color: INK, w: 130, align: "right" }); y += 18;
  if (!isQuote && !isReceipt && inv.paid > 0) {
    // Advances set off (receipt voucher numbers), then other payments
    let advanced = 0;
    for (const p of inv.payments.filter((p) => p.receiptId)) {
      advanced += p.amount;
      t(`Advance received (${p.reference ?? ""})`, tx, y, { size: 8.5, color: MUTED, w: 150 }); t(`(−) ${money(p.amount)}`, tx + 100, y, { size: 8.5, color: "#dc2626", w: 130, align: "right" }); y += 15;
    }
    if (inv.paid - advanced > 0) { t("Payment made", tx, y, { size: 8.5, color: MUTED, w: 130 }); t(`(−) ${money(inv.paid - advanced)}`, tx + 100, y, { size: 8.5, color: "#dc2626", w: 130, align: "right" }); y += 15; }
    doc.rect(tx - 4, y - 3, 234, 18).fill("#f1f5f9");
    t("Balance due", tx, y + 1, { size: 9.5, bold: true, color: INK, w: 130 }); t(money(due), tx + 100, y + 1, { size: 9.5, bold: true, color: INK, w: 130, align: "right" }); y += 20;
  }
  let ly = top;
  label("Total in words", L, ly); ly += 11;
  const words = amountInWords(inv.total);
  t(words, L, ly, { size: 8.5, bold: true, color: INK, w: notesW }); ly += h(words, notesW, 8.5, true) + 10;
  if (inv.notes) { label("Notes", L, ly); ly += 11; t(inv.notes, L, ly, { size: 8, w: notesW }); ly += h(inv.notes, notesW, 8) + 8; }
  y = Math.max(y, ly) + SECTION;

  // ── HSN-wise tax summary
  if (gstOn && [...byRate.keys()].some((r) => r > 0)) {
    const sum = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
    for (const { it, c } of lines) {
      const k = `${it.hsn ?? ""}|${it.gstRate}`;
      const r = sum.get(k) ?? { hsn: it.hsn ?? "", rate: it.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      r.taxable += c.taxable; r.cgst += c.cgst; r.sgst += c.sgst; r.igst += c.igst; sum.set(k, r);
    }
    if (y + 30 + sum.size * 13 > BOTTOM) y = newPage();
    const heads = intra ? ["HSN/SAC", "Taxable value", "CGST", "SGST", "Total tax"] : ["HSN/SAC", "Taxable value", "IGST", "Total tax"];
    const w = W / heads.length;
    doc.rect(L, y, W, 18).fill("#f8fafc"); rule(y); rule(y + 18);
    heads.forEach((hd, i) => t(hd, L + i * w + 6, y + 5.5, { size: 7, bold: true, color: MUTED, w: w - 12, align: i ? "right" : "left" }));
    y += 18;
    for (const r of sum.values()) {
      const vals = intra ? [`${r.hsn || "–"} @ ${r.rate}%`, money(r.taxable), money(r.cgst), money(r.sgst), money(r.cgst + r.sgst)] : [`${r.hsn || "–"} @ ${r.rate}%`, money(r.taxable), money(r.igst), money(r.igst)];
      vals.forEach((v, i) => t(v, L + i * w + 6, y + 5, { size: 7.5, w: w - 12, align: i ? "right" : "left" }));
      y += 18; rule(y);
    }
    y += SECTION + 4;
  }

  // ── Payment details and QR (left), signature (right), terms
  const link = isQuote || isReceipt || inv.status === "cancelled" ? null : upiLink(inv);
  const qrImage = s.upiQr || assets.upiQr;
  const qr = link ? await QRCode.toBuffer(link, { margin: 0, width: 220 }) : !isQuote && !isReceipt && due > 0 && qrImage ? dataImage(qrImage) : null;
  const payee = s.upi || (link ? upiPayee(link) : "");
  const bank = !isQuote && !isReceipt && inv.status !== "cancelled" ? [s.accountNo && (s.accountName || s.name), s.accountNo && `${s.bankName} · A/c ${s.accountNo}`, s.ifsc && `IFSC ${s.ifsc}`, s.bankBranch && `Branch ${s.bankBranch}`, payee && `UPI ${payee}`].filter(Boolean) as string[] : [];
  // Payment details and the signature stay together; long terms flow on to the next page instead of
  // pushing the whole block over (which left most of page one empty)
  const headH = Math.max(bank.length || qr ? 80 : 0, isQuote ? 0 : 76);
  if (y + headH + (inv.terms ? 40 : 0) > BOTTOM) y = newPage();
  const by = y;
  let px = L;
  if (qr) { try { doc.image(qr, L, y, { fit: [66, 66] }); } catch { /* unreadable image */ } t("Scan to pay", L, y + 69, { size: 6.5, color: MUTED, w: 66, align: "center" }); px = L + 80; }
  if (bank.length) { label("Payment details", px, y); t(bank.join("\n"), px, y + 12, { size: 8, w: W - 210 - (px - L) }); }
  let py = by + (bank.length || qr ? 80 + SECTION : 0);
  let movedOn = false;
  if (inv.terms) {
    label("Terms & conditions", L, py); py += 12;
    for (const line of inv.terms.split("\n")) {
      // Beside the signature the terms keep clear of it; below it (or on a new page) they use the full width
      const tw = !movedOn && py < by + 95 ? W - 210 : W;
      const lh = h(line || " ", tw, 7.5);
      if (py + lh > BOTTOM) { py = newPage(); movedOn = true; }
      t(line, L, py, { size: 7.5, color: MUTED, w: !movedOn && py < by + 95 ? W - 210 : W });
      py += lh + 1;
    }
    py += 13;
  }
  if (!isQuote) {
    const sx2 = R - 180;
    t(`For ${s.name || "the business"}`, sx2, by, { size: 8, w: 180, align: "right" });
    if (sign) { try { doc.image(sign, R - 150, by + 14, { fit: [150, 40], align: "right", valign: "center" }); } catch { /* unreadable image */ } }
    rule(by + 60, "#94a3b8", sx2 + 20, R, 0.6);
    t(s.signatory || "Authorised signatory", sx2, by + 65, { size: 8, bold: true, color: INK, w: 180, align: "right" });
    if (s.designation) t(s.designation, sx2, by + 77, { size: 7, color: MUTED, w: 180, align: "right" });
  }
  y = (movedOn ? py : Math.max(py, by + (isQuote ? 0 : 90))) + SECTION;

  // ── Closing lines: keep-this note, review link, the branch's own line
  const closing = [ex?.note,
    isProforma ? "This is a proforma invoice, not a tax invoice. The tax invoice follows on supply, with any advance paid set off." : "",
    isReceipt ? "Advance received against a future supply. It will be adjusted in the tax invoice for that supply." : "",
    !isQuote && s.reviewUrl ? `Happy with our service? Rate us on Google: ${s.reviewUrl}` : "", s.footer].filter(Boolean) as string[];
  if (closing.length) {
    const ct = closing.join("\n");
    if (y + h(ct, W, 7.5) + 20 > BOTTOM) y = newPage();
    rule(y); y += 10;
    t(ct, L, y, { size: 7.5, color: MUTED, w: W, align: "center" });
    y += h(ct, W, 7.5) + SECTION;
  }

  // ── E-invoice: IRN and the signed QR code from the IRP
  if (inv.irn) {
    const eqr = inv.einvoiceQr ? await QRCode.toBuffer(inv.einvoiceQr, { margin: 0, width: 260, errorCorrectionLevel: "M" }).catch(() => null) : null;
    if (y + 92 > BOTTOM) y = newPage();
    doc.roundedRect(L, y, W, 86, 4).strokeColor(LINE).lineWidth(0.7).stroke();
    if (eqr) doc.image(eqr, L + 8, y + 7, { width: 72, height: 72 });
    const ex = L + (eqr ? 92 : 10);
    label("E-invoice", ex, y + 10);
    t(`IRN: ${inv.irn}`, ex, y + 22, { size: 7.5, w: R - ex - 10 });
    t([inv.ackNo && `Ack no.: ${inv.ackNo}`, inv.ackDate && `Ack date: ${inv.ackDate}`].filter(Boolean).join("     "), ex, y + 44, { size: 7.5, w: R - ex - 10 });
    y += 92;
  }

  // ── Footer on every page
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    doc.page.margins.bottom = 0; // writing below the margin would otherwise start a blank page
    t(inv.irn ? "This is a digitally signed e-invoice." : "This is a computer-generated document.", L, doc.page.height - 30, { size: 6.8, color: MUTED, w: W / 2 });
    t(`${inv.number}  ·  Page ${i + 1} of ${pages.count}`, L + W / 2, doc.page.height - 30, { size: 6.8, color: MUTED, w: W / 2, align: "right" });
  }

  doc.end();
  return done;
}
