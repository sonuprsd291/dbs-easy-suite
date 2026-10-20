import { parseList } from "@/lib/lead-contacts";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeLead, visibleLead } from "@/lib/access";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const lead = visibleLead(auth.user, id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const dups = db.lead.findDuplicates(lead.phone, lead.email, id, parseList(lead.extraPhones), parseList(lead.extraEmails)).filter((l) => canSeeLead(auth.user, l));
  return NextResponse.json(dups.map((l) => ({ id: l.id, name: l.name, phone: l.phone, email: l.email, createdAt: l.createdAt })));
}
