/**
 * Repair pack: PDFs on WhatsApp. The device receipt, the invoice and the paid invoice go to the customer as a
 * PDF in an approved document template. Every send goes through a small queue: a failed send is retried every
 * minute up to 6 times, then the lead gets a note and its owner a notification. "Resend" puts it back in the queue.
 */
import path from "path";
import PDFDocument from "pdfkit";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { notify, leadAudience } from "@/lib/notifications";
import { getInvoice, getInvoiceAssets, sellerFor } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { getBrand } from "@/lib/config";
import { getBranch } from "@/lib/branches";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { fitParams } from "@/lib/wa-templates";
import { repairDb } from "./db";
import { repairSettings } from "./settings";
import { POWER, SERVICE_TYPES, deviceName, type RepairJob } from "./shared";

export type DocKind = "receipt" | "invoice" | "paid";
export const DOC_LABEL: Record<DocKind, string> = { receipt: "Device receipt", invoice: "Invoice", paid: "Paid invoice" };
const MAX_TRIES = 6;

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS RepairDoc (
      id TEXT PRIMARY KEY, jobId TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
      tries INTEGER NOT NULL DEFAULT 0, error TEXT, sentAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)`);
    g.exec("CREATE INDEX IF NOT EXISTS idx_repairdoc_job ON RepairDoc(jobId, kind)");
    const cols = (g.prepare("PRAGMA table_info(RepairDoc)").all() as { name: string }[]).map((c) => c.name);
    // Several items booked in together share one receipt: their rows share a batch
    if (!cols.includes("batch")) g.exec("ALTER TABLE RepairDoc ADD COLUMN batch TEXT");
    ready = true;
  }
  return g;
}
type DocRow = { id: string; jobId: string; kind: DocKind; status: "queued" | "sent" | "failed"; tries: number; error: string | null; sentAt: string | null; updatedAt: string; batch: string | null };

/** One receipt PDF for several of a customer's items booked in together (each job still shows it as its own). */
export async function queueReceipt(jobs: RepairJob[]) {
  const cfg = repairSettings().docs.receipt;
  const g = d();
  const fresh = jobs.filter((j) => !g.prepare("SELECT 1 FROM RepairDoc WHERE jobId = ? AND kind = 'receipt' AND status != 'failed'").get(j.id));
  if (!cfg.template || !fresh.length) return;
  const batch = createId(), now = new Date().toISOString();
  const ins = g.prepare("INSERT INTO RepairDoc (id, jobId, kind, status, tries, batch, createdAt, updatedAt) VALUES (?, ?, 'receipt', 'queued', 0, ?, ?, ?)");
  let first: string | null = null;
  for (const j of fresh) { const id = createId(); first ??= id; ins.run(id, j.id, batch, now, now); }
  await attempt(g.prepare("SELECT * FROM RepairDoc WHERE id = ?").get(first) as DocRow);
}

/** Latest state of each document for a job (for the job page). */
export function docStates(jobId: string): Partial<Record<DocKind, { status: string; error: string | null; at: string }>> {
  const out: Partial<Record<DocKind, { status: string; error: string | null; at: string }>> = {};
  for (const r of d().prepare("SELECT * FROM RepairDoc WHERE jobId = ? ORDER BY createdAt").all(jobId) as DocRow[]) out[r.kind] = { status: r.status, error: r.error, at: r.sentAt ?? r.updatedAt };
  return out;
}

/** Put a document in the queue (once per job and kind, unless `again`), and try it straight away. */
export async function queueDoc(job: RepairJob, kind: DocKind, again = false) {
  const cfg = repairSettings().docs[kind];
  if (!cfg.template) return { ok: false as const, error: `Pick a WhatsApp template for the ${DOC_LABEL[kind].toLowerCase()} in CRM settings → Repair jobs` };
  const g = d();
  const prev = g.prepare("SELECT * FROM RepairDoc WHERE jobId = ? AND kind = ? ORDER BY createdAt DESC LIMIT 1").get(job.id, kind) as DocRow | undefined;
  if (prev && !again && prev.status !== "failed") return { ok: true as const };
  const now = new Date().toISOString(), id = createId();
  g.prepare("INSERT INTO RepairDoc (id, jobId, kind, status, tries, createdAt, updatedAt) VALUES (?, ?, ?, 'queued', 0, ?, ?)").run(id, job.id, kind, now, now);
  await attempt(g.prepare("SELECT * FROM RepairDoc WHERE id = ?").get(id) as DocRow);
  return { ok: true as const };
}

/** Every minute: retry what's still queued; also send paid invoices that got paid since. */
export async function runDocQueue() {
  const g = d();
  for (const r of g.prepare("SELECT * FROM RepairDoc WHERE status = 'queued' AND updatedAt < ? LIMIT 20").all(new Date(Date.now() - 50_000).toISOString()) as DocRow[]) await attempt(r);
  // Paid invoices: once per job, when the linked invoice is fully paid
  const cfg = repairSettings().docs.paid;
  if (cfg.template && cfg.auto) {
    const jobs = g.prepare(`SELECT j.id FROM RepairJob j WHERE j.invoiceId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM RepairDoc r WHERE r.jobId = j.id AND r.kind = 'paid')
      ORDER BY j.updatedAt DESC LIMIT 200`).all() as { id: string }[];
    const seen = new Set<string>();
    for (const { id } of jobs) {
      const job = repairDb.get(id);
      const inv = job?.invoiceId ? getInvoice(job.invoiceId) : null;
      if (!job || !inv || seen.has(inv.id) || inv.total <= 0 || inv.paid < inv.total) continue;
      seen.add(inv.id); // one paid invoice per invoice, even when it covers several devices
      await queueDoc(job, "paid");
      for (const other of repairDb.list({ leadId: job.leadId })) if (other.invoiceId === inv.id && other.id !== job.id) d().prepare("INSERT INTO RepairDoc (id, jobId, kind, status, tries, createdAt, updatedAt) VALUES (?, ?, 'paid', 'sent', 0, ?, ?)").run(createId(), other.id, new Date().toISOString(), new Date().toISOString());
    }
  }
}

async function attempt(r: DocRow) {
  const g = d();
  const job = repairDb.get(r.jobId);
  const lead = job ? db.lead.findById(job.leadId) : null;
  // The rows sent together with this one (several items on one receipt)
  const rowIds = r.batch ? (g.prepare("SELECT id FROM RepairDoc WHERE batch = ? AND status = 'queued'").all(r.batch) as { id: string }[]).map((x) => x.id) : [r.id];
  if (!rowIds.includes(r.id)) rowIds.push(r.id);
  const jobs = r.batch ? (g.prepare("SELECT jobId FROM RepairDoc WHERE batch = ?").all(r.batch) as { jobId: string }[]).map((x) => repairDb.get(x.jobId)).filter((j): j is RepairJob => !!j) : job ? [job] : [];
  const setRows = (sql: string, ...args: unknown[]) => { for (const id of rowIds) g.prepare(sql).run(...args, id); };
  const fail = (error: string) => {
    const tries = r.tries + 1;
    const final = tries >= MAX_TRIES;
    setRows("UPDATE RepairDoc SET status = ?, tries = ?, error = ?, updatedAt = ? WHERE id = ?", final ? "failed" : "queued", tries, error.slice(0, 300), new Date().toISOString());
    if (final && lead && job) {
      db.leadNote.add(lead.id, null, `${DOC_LABEL[r.kind]} PDF for ${job.code} couldn't be sent on WhatsApp after ${MAX_TRIES} tries: ${error.slice(0, 160)}. Use Resend, or send it by hand.`, "system");
      void notify(leadAudience(lead), { kind: "task", title: `${DOC_LABEL[r.kind]} not delivered: ${job.code}`, body: lead.name, url: `/crm/repair/${job.id}` });
    }
  };
  try {
    if (!job || !lead) return fail("The job or its lead was deleted");
    if (!lead.phone) return fail("No phone number on the lead");
    const cfg = repairSettings().docs[r.kind];
    if (!cfg.template) return fail("No WhatsApp template picked");
    const inv = r.kind === "receipt" ? null : job.invoiceId ? getInvoice(job.invoiceId) : null;
    if (r.kind !== "receipt" && !inv) return fail("Make the invoice first");
    const pdf = r.kind === "receipt" ? await renderReceiptPdf(jobs.length ? jobs : [job]) : await renderInvoicePdf(inv!);
    const ref = r.kind === "receipt" ? (jobs.length ? jobs : [job]).map((j) => j.code).join(", ") : inv!.number;
    const file = `${r.kind === "receipt" ? "Receipt" : r.kind === "paid" ? "Paid-Invoice" : "Invoice"}-${(r.kind === "receipt" ? job.code : ref).replace(/[^\w-]+/g, "-")}.pdf`;
    const first = (lead.name ?? "").trim().split(/\s+/)[0] || "there";
    const amount = inv ? `₹${(inv.total / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "";
    // {{1}} the document number, {{2}} first name, {{3}} amount (trimmed to what the template has)
    const params = await fitParams(cfg.template, cfg.lang, [ref, first, amount]);
    const res = await sendWhatsAppText(lead.phone, `${DOC_LABEL[r.kind]} ${ref}`, { name: cfg.template, language: cfg.lang, params, document: { buf: pdf, name: file } }, lead.id, "auto");
    if (!res.ok) return fail(res.error);
    setRows("UPDATE RepairDoc SET status = 'sent', tries = ?, error = NULL, sentAt = ?, updatedAt = ? WHERE id = ?", r.tries + 1, new Date().toISOString(), new Date().toISOString());
    db.leadNote.add(lead.id, null, `${DOC_LABEL[r.kind]} PDF sent on WhatsApp (${ref})`, "system");
  } catch (e) {
    fail(e instanceof Error ? e.message : "Could not send");
  }
}

const FONT = path.join(process.cwd(), "public", "fonts", "DejaVuSans.ttf");
const BOLD = path.join(process.cwd(), "public", "fonts", "DejaVuSans-Bold.ttf");
const dataImage = (u?: string) => { const m = u?.match(/^data:image\/(png|jpeg);base64,(.+)$/); return m ? Buffer.from(m[2], "base64") : null; };
const rupees = (n: number) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The device receipt (job sheet) as a PDF, with the branch's own details when it has them. */
export function renderReceiptPdf(input: RepairJob | RepairJob[]): Promise<Buffer> {
  const jobs = Array.isArray(input) ? input : [input];
  const job = jobs[0];
  const lead = db.lead.findById(job.leadId);
  const seller = sellerFor(lead?.branchId);
  const branch = getBranch(lead?.branchId);
  const terms = branch?.details.terms || repairSettings().terms;
  const assets = getInvoiceAssets();
  const logo = dataImage(assets.logo), stamp = dataImage(seller.stamp) ?? dataImage(assets.signature);
  const accent = /^#[0-9a-f]{6}$/i.test(getBrand().color) ? getBrand().color : "#2563eb";

  const doc = new PDFDocument({ size: "A4", margin: 40, font: FONT, info: { Title: `Device receipt ${job.code}` } });
  doc.registerFont("R", FONT); doc.registerFont("B", BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res, rej) => { doc.on("end", () => res(Buffer.concat(chunks))); doc.on("error", rej); });
  const L = 40, R = doc.page.width - 40, W = R - L;
  const t = (s: string, x: number, y: number, o: { w?: number; size?: number; bold?: boolean; color?: string; align?: "left" | "right" } = {}) =>
    doc.font(o.bold ? "B" : "R").fontSize(o.size ?? 9).fillColor(o.color ?? "#334155").text(s, x, y, { width: o.w, align: o.align ?? "left" });

  doc.rect(L, 30, W, 3).fill(accent);
  let y = 44, x = L;
  if (logo) { try { doc.image(logo, L, y, { fit: [90, 44] }); x = L + 100; } catch { /* unreadable */ } }
  t(seller.name || getBrand().name, x, y, { size: 13, bold: true, color: "#0f172a", w: W * 0.6 - (x - L) });
  t([seller.address, [seller.phone, seller.email].filter(Boolean).join("  ·  "), seller.gstin && `GSTIN ${seller.gstin}`].filter(Boolean).join("\n"), x, y + 18, { size: 8, w: W * 0.6 - (x - L) });
  t(`${repairSettings().itemLabel.toUpperCase()} RECEIPT`, R - 200, y, { size: 16, color: accent, w: 200, align: "right" });
  t(jobs.map((j) => j.code).join(", "), R - 200, y + 22, { size: 11, bold: true, color: "#0f172a", w: 200, align: "right" });
  t(new Date(job.receivedAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }), R - 200, y + 38, { size: 8, w: 200, align: "right" });
  y = Math.max(doc.y, y + 60) + 14;
  doc.moveTo(L, y).lineTo(R, y).strokeColor("#e2e8f0").lineWidth(0.7).stroke(); y += 12;

  const block = (title: string, rows: [string, string | null | undefined][], bx: number, bw: number, by: number) => {
    t(title.toUpperCase(), bx, by, { size: 7, bold: true, color: "#64748b" }); by += 12;
    for (const [k, v] of rows) { if (!v) continue; t(k, bx, by, { size: 8.5, color: "#64748b", w: 90 }); t(v, bx + 92, by, { size: 8.5, w: bw - 92 }); by = Math.max(doc.y, by + 12) + 2; }
    return by;
  };
  const item = repairSettings().itemLabel;
  y = block("Customer", [["Name", lead?.name], ["Phone", lead?.phone], ["Email", lead?.email], ["Address", [lead?.address, lead?.city, lead?.zip].filter(Boolean).join(", ")]], L, W, y) + 6;
  // One section per item handed over
  jobs.forEach((j, i) => {
    if (y > doc.page.height - 200) { doc.addPage(); y = 50; }
    doc.moveTo(L, y).lineTo(R, y).strokeColor("#e2e8f0").lineWidth(0.7).stroke(); y += 10;
    const title = `${jobs.length > 1 ? `${i + 1}. ` : ""}${j.deviceType}: ${deviceName(j)} (${j.code})`;
    t(title, L, y, { size: 10, bold: true, color: "#0f172a", w: W }); y = doc.y + 6;
    y = block(item, [["Serial", j.serial], ["Problem", j.issue], ["Error shown", j.errorMsg], ["Received with", j.accessories],
      ["Condition", [j.condition, j.liquid && "Liquid damage", j.physical && "Physical damage"].filter(Boolean).join(", ")],
      ["Power", POWER.find((p) => p.id && p.id === j.power)?.label], ["Service", j.serviceType !== "store" ? SERVICE_TYPES.find((x) => x.id === j.serviceType)?.label : null],
      ["Estimate", j.estimate ? `${rupees(j.estimate)} (final amount after diagnosis)` : null], ["Diagnostic charges", j.diagCharge ? rupees(j.diagCharge) : null],
      ["Ready by", j.promisedAt ? new Date(j.promisedAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null]], L, W, y) + 4;
    if (j.onsiteAgreed) { t("Customer agreed to onsite checking charges.", L, y, { size: 8.5, w: W }); y = doc.y + 6; }
  });
  y += 6;
  if (terms) { t("TERMS", L, y, { size: 7, bold: true, color: "#64748b" }); y += 11; t(terms, L, y, { size: 7.5, color: "#64748b", w: W }); y = doc.y + 18; }
  if (stamp) { try { doc.image(stamp, R - 140, y, { fit: [140, 50] }); } catch { /* unreadable */ } }
  y += 56;
  doc.moveTo(L, y).lineTo(L + 200, y).strokeColor("#cbd5e1").stroke();
  doc.moveTo(R - 200, y).lineTo(R, y).stroke();
  t("Customer signature", L, y + 4, { size: 8, color: "#64748b" });
  t(`For ${seller.name || getBrand().name}`, R - 200, y + 4, { size: 8, color: "#64748b", w: 200, align: "right" });
  doc.end();
  return done;
}
