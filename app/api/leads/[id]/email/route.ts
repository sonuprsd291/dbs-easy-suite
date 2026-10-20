import { allEmails, emailKey } from "@/lib/lead-contacts";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";

type Ctx = { params: Promise<{ id: string }> };

/** Sends an email to the lead from the CRM's SMTP account; replies go to the sender's own address. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const lead = visibleLead(auth.user, id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (!lead.email) return NextResponse.json({ error: "This lead has no email address" }, { status: 400 });
  const { subject, body, to: toRaw } = await req.json().catch(() => ({}));
  const mine = allEmails(lead);
  const to = typeof toRaw === "string" && mine.some((m) => emailKey(m) === emailKey(toRaw)) ? toRaw.trim() : lead.email;
  const subj = typeof subject === "string" ? subject.trim().slice(0, 200) : "";
  const text = typeof body === "string" ? body.trim().slice(0, 20000) : "";
  if (!subj) return NextResponse.json({ error: "Add a subject" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "Write a message first" }, { status: 400 });
  if (!isMailConfigured()) {
    return NextResponse.json({ error: "Email isn't set up yet. An admin can add SMTP details in Settings → Email." }, { status: 400 });
  }
  try {
    await sendMail({
      to,
      subject: subj,
      text,
      html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>`,
      replyTo: auth.user.email,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not send the email" }, { status: 502 });
  }
  db.lead.markResponded(id, auth.user.id);
  db.leadNote.add(id, auth.user.id, `Emailed ${to} — “${subj}”\n\n${text.slice(0, 1000)}`, "comment");
  return NextResponse.json({ ok: true }, { status: 201 });
}
