import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";

/** Live duplicate check for the Add lead form: leads (you can see) with the same phone or email. */
/** POST, so phone numbers and emails never end up in access logs as part of a URL. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { phone?: unknown; email?: unknown };
  const phone = (typeof body.phone === "string" ? body.phone : "").slice(0, 40), email = (typeof body.email === "string" ? body.email : "").slice(0, 120);
  if (phone.replace(/\D/g, "").length < 7 && !email.includes("@")) return NextResponse.json({ duplicates: [] });
  const stages = new Map(db.stage.findMany().map((s) => [s.id, s.name]));
  const dups = db.lead.findDuplicates(phone || undefined, email || undefined)
    .filter((l) => canSeeLead(auth.user, l)).slice(0, 3)
    .map((l) => ({ id: l.id, name: l.name, company: l.company, phone: l.phone, email: l.email, stage: stages.get(l.stageId) ?? "", createdAt: l.createdAt }));
  return NextResponse.json({ duplicates: dups });
}
