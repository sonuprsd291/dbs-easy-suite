import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import db, { getDb } from "@/lib/db";
import { visibleJob } from "@/lib/packs/repair/service";
import { replyWindowOpen, sendWhatsAppText, waNumber } from "@/lib/whatsapp";

type Ctx = { params: Promise<{ id: string }> };

/** The job's customer on the business WhatsApp: the last few messages, and whether a typed message can go now. */
function chat(phone: string) {
  const conv = db.conversation.findByWaId(waNumber(phone));
  const recent = conv
    ? (getDb().prepare("SELECT direction, type, body, createdAt FROM Message WHERE conversationId = ? ORDER BY createdAt DESC LIMIT 6").all(conv.id) as { direction: string; type: string; body: string | null; createdAt: string }[]).reverse()
    : [];
  return { open: replyWindowOpen(phone), recent: recent.map((m) => ({ in: m.direction === "inbound", text: m.body || `[${m.type}]`, at: m.createdAt })) };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  const phone = job ? db.lead.findById(job.leadId)?.phone : null;
  if (!job || !phone) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json(chat(phone));
}

/** Anyone working on the job (technicians too) can message its customer from the business number. { text } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  const lead = job ? db.lead.findById(job.leadId) : null;
  if (!job || !lead?.phone) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const text = String(((await req.json().catch(() => ({}))) as { text?: unknown }).text ?? "").trim().slice(0, 2000);
  if (!text) return NextResponse.json({ error: "Type a message" }, { status: 400 });
  if (!replyWindowOpen(lead.phone)) return NextResponse.json({ error: "The customer hasn't written in the last 24 hours, so WhatsApp only allows templates. Call them, or ask the branch to send a template." }, { status: 400 });
  const r = await sendWhatsAppText(lead.phone, text, undefined, lead.id, auth.user.id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  db.leadNote.add(lead.id, auth.user.id, `${auth.user.name} messaged the customer on WhatsApp about ${job.code}`, "system");
  return NextResponse.json(chat(lead.phone));
}
