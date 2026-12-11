import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { fillBusiness } from "@/lib/wa-tokens";

type Ctx = { params: Promise<{ id: string }> };

/** Send an approved WhatsApp template to this lead: { name, language?, params?: string[] } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const lead = visibleLead(auth.user, (await params).id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (!lead.phone) return NextResponse.json({ error: "This lead has no phone number" }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!/^[a-z0-9_]{1,120}$/.test(name)) return NextResponse.json({ error: "Enter the exact approved template name (lowercase, numbers, underscores)" }, { status: 400 });
  const language = typeof b.language === "string" && b.language.trim() ? b.language.trim().slice(0, 10) : "en";
  const values = fillBusiness((Array.isArray(b.params) ? b.params : []).slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 300)), lead.branchId);
  const r = await sendWhatsAppText(lead.phone, `[Template ${name}] ${values.join(" | ")}`, { name, language, params: values }, lead.id, auth.user.id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  db.leadNote.add(lead.id, auth.user.id, `WhatsApp template “${name}” sent`, "system");
  db.lead.markResponded(lead.id, auth.user.id);
  return NextResponse.json({ ok: true });
}
