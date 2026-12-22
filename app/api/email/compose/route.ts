import { NextRequest, NextResponse } from "next/server";
import { threads } from "@/lib/email-db";
import { bad, myMailboxes, requireEmail } from "@/lib/email-api";
import { addresses, bodyFrom, filesFrom, newThreadFor, sendInThread } from "@/lib/email-out";

/** A new email (form data: mailboxId, to, cc, subject, text or html, files). Starts a conversation with the first To. */
export async function POST(req: NextRequest) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Nothing to send");
  const m = myMailboxes(g.user).find((x) => x.id === String(form.get("mailboxId") ?? ""));
  if (!m) return bad("Pick the mailbox to send from");
  const to = addresses(form.get("to")), cc = addresses(form.get("cc"));
  if (!to?.length) return bad("Check the To address");
  if (!cc) return bad("Check the Cc addresses");
  const subject = String(form.get("subject") ?? "").trim().slice(0, 250);
  const body = bodyFrom(form);
  if (!subject) return bad("Add a subject");
  const files = await filesFrom(form);
  if ("error" in files) return bad(files.error);
  if (!body.text && !body.html && !files.files.length) return bad("Write your email");
  const t = newThreadFor(m, to[0], subject);
  threads.update(t.id, { assignedTo: g.user.id });
  const msg = await sendInThread(m, t, { to, cc, subject, text: body.text, html: body.html, files: files.files, by: g.user.id, reply: false });
  if (msg.status !== "sent") { threads.remove(t.id); return NextResponse.json({ error: msg.error }, { status: 502 }); }
  return NextResponse.json({ thread: threads.get(t.id) }, { status: 201 });
}
