import fs from "fs";
import { allEmails, emailKey } from "@/lib/lead-contacts";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";

type Ctx = { params: Promise<{ id: string }> };

const MAX_FILES = 5;
const MAX_TOTAL = 15 * 1024 * 1024; // mail servers usually cap a message near 25 MB once encoded
const BLOCKED = /\.(exe|bat|cmd|com|scr|msi|js|jse|vbs|vbe|jar|ps1|sh|dll|apk|lnk)$/i;

/** Sends an email to the lead from the CRM's SMTP account; replies go to the sender's own address. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const lead = visibleLead(auth.user, id);
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (!lead.email) return NextResponse.json({ error: "This lead has no email address" }, { status: 400 });
  // JSON (text only) or multipart (with files). Files come from the computer ("file") and/or this lead's Files tab ("attachmentId").
  const isForm = (req.headers.get("content-type") || "").includes("multipart/form-data");
  let subject: unknown, body: unknown, toRaw: unknown;
  const attachments: { filename: string; content: Buffer; contentType?: string }[] = [];
  if (isForm) {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Could not read the form" }, { status: 400 });
    subject = form.get("subject"); body = form.get("body"); toRaw = form.get("to");
    for (const aid of form.getAll("attachmentId")) {
      const row = typeof aid === "string" ? db.leadAttachment.findById(aid) : null;
      if (!row || row.leadId !== id) return NextResponse.json({ error: "One of the chosen files is no longer on this lead" }, { status: 400 });
      try { attachments.push({ filename: row.filename, content: fs.readFileSync(db.leadAttachment.filePath(row.id)), contentType: row.mime || undefined }); }
      catch { return NextResponse.json({ error: `${row.filename} could not be read` }, { status: 400 }); }
    }
    for (const f of form.getAll("file")) {
      if (typeof f === "string") continue;
      attachments.push({ filename: f.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "file", content: Buffer.from(await f.arrayBuffer()), contentType: f.type || undefined });
    }
  } else {
    ({ subject, body, to: toRaw } = await req.json().catch(() => ({})));
  }
  if (attachments.length > MAX_FILES) return NextResponse.json({ error: `Attach up to ${MAX_FILES} files` }, { status: 400 });
  const bad = attachments.find((x) => BLOCKED.test(x.filename));
  if (bad) return NextResponse.json({ error: `${bad.filename}: this file type can't be emailed (mail servers reject it). Zip it first.` }, { status: 400 });
  const total = attachments.reduce((n, x) => n + x.content.length, 0);
  if (total > MAX_TOTAL) return NextResponse.json({ error: `Attachments are ${(total / 1048576).toFixed(1)} MB. Keep the total under ${MAX_TOTAL / 1048576} MB.` }, { status: 413 });
  const mine = allEmails(lead);
  const to = typeof toRaw === "string" && mine.some((m) => emailKey(m) === emailKey(toRaw)) ? toRaw.trim() : lead.email;
  const subj = typeof subject === "string" ? subject.trim().slice(0, 200) : "";
  const text = typeof body === "string" ? body.trim().slice(0, 20000) : "";
  if (!subj) return NextResponse.json({ error: "Add a subject" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "Write a message first" }, { status: 400 });
  if (!isMailConfigured()) {
    return NextResponse.json({ error: "Email isn't set up yet. An admin can add SMTP details in Core settings → Email & push." }, { status: 400 });
  }
  try {
    await sendMail({
      to,
      subject: subj,
      text,
      html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>`,
      replyTo: auth.user.email,
      attachments,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not send the email" }, { status: 502 });
  }
  db.lead.markResponded(id, auth.user.id);
  db.leadNote.add(id, auth.user.id, `Emailed ${to} — “${subj}”${attachments.length ? ` (📎 ${attachments.map((x) => x.filename).join(", ").slice(0, 200)})` : ""}\n\n${text.slice(0, 1000)}`, "comment");
  return NextResponse.json({ ok: true }, { status: 201 });
}
