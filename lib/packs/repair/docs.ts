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
import { defaultBranchId, getBranch } from "@/lib/branches";
import { replyWindowOpen, sendWhatsAppDocument, sendWhatsAppText } from "@/lib/whatsapp";
import { fitParams } from "@/lib/wa-templates";
import { repairDb } from "./db";
import { repairSettings } from "./settings";
import { DEFAULT_DOC_VALUES, POWER, SERVICE_TYPES, deviceName, type RepairJob } from "./shared";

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
  const lead = jobs[0] ? db.lead.findById(jobs[0].leadId) : null;
  if (!fresh.length || (!cfg.template && !(lead?.phone && replyWindowOpen(lead.phone)))) return;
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
  // Without a template it can still go as a plain PDF while the customer's 24-hour reply window is open
  const lead = db.lead.findById(job.leadId);
  if (!cfg.template && !(lead?.phone && replyWindowOpen(lead.phone))) return { ok: false as const, error: `The customer hasn't written in the last 24 hours, so WhatsApp needs a template: pick one for the ${DOC_LABEL[kind].toLowerCase()} in Settings → Repair jobs` };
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
    const open = replyWindowOpen(lead.phone);
    if (!cfg.template && !open) return fail("No WhatsApp template picked, and the customer hasn't written in the last 24 hours");
    const inv = r.kind === "receipt" ? null : job.invoiceId ? getInvoice(job.invoiceId) : null;
    if (r.kind !== "receipt" && !inv) return fail("Make the invoice first");
    const pdf = r.kind === "receipt" ? await renderReceiptPdf(jobs.length ? jobs : [job]) : await renderInvoicePdf(inv!);
    const ref = r.kind === "receipt" ? (jobs.length ? jobs : [job]).map((j) => j.code).join(", ") : inv!.number;
    const file = `${r.kind === "receipt" ? "Receipt" : r.kind === "paid" ? "Paid-Invoice" : "Invoice"}-${(r.kind === "receipt" ? job.code : ref).replace(/[^\w-]+/g, "-")}.pdf`;
    const first = (lead.name ?? "").trim().split(/\s+/)[0] || "there";
    const amount = inv ? `₹${(inv.total / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "";
    // {{1}} the document number, {{2}} first name, {{3}} amount (trimmed to what the template has)
    let res: { ok: true } | { ok: false; error: string };
    if (cfg.template) {
      const branchName = getBranch(lead.branchId ?? null)?.name ?? "";
      const vals: Record<string, string> = { ref, name: first, amount, code: (jobs.length ? jobs : [job]).map((j) => j.code).join(", "), device: (jobs.length ? jobs : [job]).map((j) => deviceName(j)).join(", "), branch: branchName };
      const order = cfg.params?.length ? cfg.params : DEFAULT_DOC_VALUES;
      const params = await fitParams(cfg.template, cfg.lang, order.map((k) => vals[k] ?? ""));
      res = await sendWhatsAppText(lead.phone, `${DOC_LABEL[r.kind]} ${ref}`, { name: cfg.template, language: cfg.lang, params, document: { buf: pdf, name: file } }, lead.id, "auto");
    } else {
      const biz = getBrand().name || "us";
      const caption = r.kind === "receipt" ? `Hi ${first}, here is your device receipt (${ref}) from ${biz}.` : r.kind === "paid" ? `Hi ${first}, thank you for your payment. Here is your paid invoice ${ref}.` : `Hi ${first}, here is your invoice ${ref}${amount ? ` for ${amount}` : ""}.`;
      res = await sendWhatsAppDocument(lead.phone, caption, { buf: pdf, name: file }, lead.id, "auto");
    }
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

/**
 * The device receipt (acknowledgement of handover) as a PDF, with the branch's own details when it has them:
 * who handed what over, the devices with serial and complaint, what came with them, who received them,
 * the diagnosis charges, stamp, both signatures and the terms.
 */
export function renderReceiptPdf(input: RepairJob | RepairJob[]): Promise<Buffer> {
  const jobs = Array.isArray(input) ? input : [input];
  const job = jobs[0];
  const lead = db.lead.findById(job.leadId) as (ReturnType<typeof db.lead.findById> & { state?: string | null }) | null;
  const seller = sellerFor(lead?.branchId ?? defaultBranchId());
  const branch = getBranch(lead?.branchId ?? defaultBranchId());
  const terms = branch?.details.terms || repairSettings().terms;
  const assets = getInvoiceAssets();
  const logo = dataImage(assets.logo), stamp = dataImage(seller.stamp) ?? dataImage(assets.signature);
  const accent = /^#[0-9a-f]{6}$/i.test(getBrand().color) ? getBrand().color : "#2563eb";
  const name = seller.name || getBrand().name;
  const item = repairSettings().itemLabel;

  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, font: FONT, info: { Title: `${item} receipt ${jobs.map((j) => j.code).join(", ")}`, Author: name } });
  doc.registerFont("R", FONT); doc.registerFont("B", BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res, rej) => { doc.on("end", () => res(Buffer.concat(chunks))); doc.on("error", rej); });
  const L = 40, R = doc.page.width - 40, W = R - L, BOTTOM = doc.page.height - 50;
  const INK = "#0f172a", BODY = "#334155", MUTED = "#64748b", LINE = "#e2e8f0";
  const t = (s: string, x: number, y: number, o: { w?: number; size?: number; bold?: boolean; color?: string; align?: "left" | "right" | "center" } = {}) =>
    doc.font(o.bold ? "B" : "R").fontSize(o.size ?? 9).fillColor(o.color ?? BODY).text(s, x, y, { width: o.w, align: o.align ?? "left", lineGap: (o.size ?? 9) * 0.25 });
  const h = (s: string, w: number, size = 8.5, bold = false) => { doc.font(bold ? "B" : "R").fontSize(size); return doc.heightOfString(s || " ", { width: w, lineGap: size * 0.25 }); };
  const rule = (y: number) => doc.moveTo(L, y).lineTo(R, y).strokeColor(LINE).lineWidth(0.7).stroke();
  const label = (s: string, x: number, y: number, w?: number) => t(s.toUpperCase(), x, y, { size: 7, bold: true, color: MUTED, w });
  const room = (need: number, y: number) => (y + need > BOTTOM ? (doc.addPage(), 50) : y);
  const fmt = (d: string, time = false) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) });

  // ── Header: the branch (or business) on the left, the badge on the right
  doc.rect(L, 30, W, 3).fill(accent);
  let y = 44, x = L;
  if (logo) { try { doc.image(logo, L, y, { fit: [90, 44] }); x = L + 100; } catch { /* unreadable */ } }
  const hw = W * 0.6 - (x - L);
  t(name, x, y, { size: 14, bold: true, color: INK, w: hw });
  let hy = y + h(name, hw, 14, true) + 2;
  const contact = [seller.tagline, seller.address, [seller.phone && `Mobile: ${seller.phone}`, seller.email].filter(Boolean).join("  |  "), seller.website, seller.gstin && `GSTIN ${seller.gstin}`].filter(Boolean).join("\n");
  if (contact) { t(contact, x, hy, { size: 8, w: hw }); hy += h(contact, hw, 8); }
  doc.roundedRect(R - 190, y, 190, 40, 4).fill(accent);
  t(`${item.toUpperCase()} RECEIPT`, R - 190, y + 7, { size: 11, bold: true, color: "#ffffff", w: 190, align: "center" });
  t("Acknowledgement of handover", R - 190, y + 23, { size: 7.5, color: "#ffffff", w: 190, align: "center" });
  y = Math.max(hy, y + 48) + 12;
  rule(y); y += 12;

  // ── Received from / receipt details
  const cw = W / 2 - 12;
  const via = SERVICE_TYPES.find((s) => s.id === job.serviceType)?.label ?? "Store visit";
  const from = [lead?.phone, lead?.email, lead?.address, [lead?.city, lead?.state, lead?.zip].filter(Boolean).join(", ")].filter(Boolean).join("\n");
  label("Received from", L, y, cw);
  t(lead?.name || "Customer", L, y + 12, { size: 10, bold: true, color: INK, w: cw });
  let ly = y + 12 + h(lead?.name || "Customer", cw, 10, true);
  if (from) { t(from, L, ly, { size: 8.5, w: cw }); ly += h(from, cw, 8.5); }
  const rx = L + W / 2 + 12;
  label("Receipt details", rx, y, cw);
  let ry = y + 12;
  for (const [k, v] of [["Reference no.", jobs.map((j) => j.code).join(", ")], ["Date", fmt(job.receivedAt, true)], ["Branch", seller.branch], ["Received via", via]] as [string, string | undefined][]) {
    if (!v) continue;
    t(k, rx, ry, { size: 8.5, color: MUTED, w: 80 }); t(v, rx + 82, ry, { size: 8.5, bold: true, color: INK, w: cw - 82 });
    ry += Math.max(h(v, cw - 82, 8.5, true), 12) + 2;
  }
  y = Math.max(ly, ry) + 14;

  // ── Tables: devices, then what came with them
  const table = (title: string, head: string[], widths: number[], rows: string[][]) => {
    y = room(50, y);
    label(title, L, y); y += 12;
    const xs = widths.reduce<number[]>((a, w, i) => [...a, i ? a[i - 1] + widths[i - 1] : L], []);
    doc.rect(L, y, W, 17).fill("#f1f5f9");
    head.forEach((hd, i) => t(hd, xs[i] + 5, y + 4.5, { size: 7.5, bold: true, color: MUTED, w: widths[i] - 10 }));
    y += 17;
    for (const r of rows) {
      const rh = Math.max(...r.map((c, i) => h(c, widths[i] - 10, 8.5))) + 10;
      y = room(rh, y);
      r.forEach((c, i) => t(c, xs[i] + 5, y + 5, { size: 8.5, color: i === 1 ? INK : BODY, w: widths[i] - 10 }));
      y += rh; rule(y);
    }
    y += 12;
  };
  const n = 22;
  table(`${item} details`, ["#", item, "Serial no.", "Complaint"], [n, (W - n) * 0.34, (W - n) * 0.22, (W - n) * 0.44],
    jobs.map((j, i) => [String(i + 1), [j.deviceType, deviceName(j) !== j.deviceType ? deviceName(j) : ""].filter(Boolean).join(" · "), j.serial || "–", [j.issue, j.errorMsg && `Error: ${j.errorMsg}`].filter(Boolean).join("\n") || "–"]));
  table("Intake record", ["#", "Accessories received", "Condition", "Power"], [n, (W - n) * 0.4, (W - n) * 0.4, (W - n) * 0.2],
    jobs.map((j, i) => [String(i + 1), j.accessories || "None", [j.condition, j.liquid && "Liquid damage", j.physical && "Physical damage"].filter(Boolean).join(", ") || "–", POWER.find((p) => p.id && p.id === j.power)?.label ?? "–"]));

  // ── Received by, ready by, charges
  y = room(70, y);
  const by = [...new Set(jobs.map((j) => j.technicianId || j.createdBy).filter((v): v is string => !!v))].map((id) => db.user.findById(id)?.name).filter(Boolean).join(", ");
  const facts: [string, string][] = [];
  if (by) facts.push(["Received by", by]);
  const ready = jobs.map((j) => j.promisedAt).filter((v): v is string => !!v).sort().at(-1);
  if (ready) facts.push(["Ready by", fmt(ready)]);
  const est = jobs.reduce((a, j) => a + (j.estimate || 0), 0);
  if (est) facts.push(["Estimate", `${rupees(est)} (final amount after diagnosis)`]);
  for (const [k, v] of facts) { t(k, L, y, { size: 8.5, color: MUTED, w: 90 }); t(v, L + 92, y, { size: 8.5, bold: true, color: INK, w: W - 92 }); y += 14; }
  const diag = jobs.reduce((a, j) => a + (j.diagCharge || 0), 0);
  y += 4;
  doc.roundedRect(L, y, W, 30, 4).fill("#f8fafc");
  t(diag ? `Diagnosis charges ${rupees(diag)}` : "Diagnosis charges to be advised", L + 10, y + 6, { size: 9, bold: true, color: INK, w: W - 20 });
  if (diag) t("Adjustable in your final repair bill if you go ahead with the repair.", L + 10, y + 18, { size: 7.5, color: MUTED, w: W - 20 });
  y += 38;
  if (jobs.some((j) => j.onsiteAgreed)) { t("The customer agreed to the onsite checking charges.", L, y, { size: 8.5, w: W }); y += 14; }

  // ── Stamp and signatures
  y = room(90, y + 6);
  if (stamp) { try { doc.image(stamp, R - 150, y, { fit: [150, 50], align: "right" }); } catch { /* unreadable */ } }
  y += 58;
  doc.moveTo(L, y).lineTo(L + 190, y).strokeColor("#94a3b8").lineWidth(0.6).stroke();
  doc.moveTo(R - 190, y).lineTo(R, y).stroke();
  t("Customer signature", L, y + 4, { size: 8, color: MUTED, w: 190 });
  t(`Authorised signatory for ${name}`, R - 190, y + 4, { size: 8, color: MUTED, w: 190, align: "right" });
  y += 26;

  // ── Terms, closing line, acknowledgement
  if (terms) {
    y = room(h(terms, W, 7.5) + 20, y);
    label("Terms and conditions", L, y); y += 11;
    t(terms, L, y, { size: 7.5, color: MUTED, w: W }); y += h(terms, W, 7.5) + 12;
  }
  const ack = `By signing, the customer confirms handing over the ${item.toLowerCase()}(s) and accessories listed above in the condition described, and accepts the terms. Please bring this receipt (or quote the reference number) when collecting.`;
  const tail = [seller.footer, ack].filter(Boolean).join("\n");
  y = room(h(tail, W, 7.5) + 14, y);
  rule(y); y += 8;
  t(tail, L, y, { size: 7.5, color: MUTED, w: W, align: "center" });
  doc.end();
  return done;
}
