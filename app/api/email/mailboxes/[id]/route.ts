import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { mailboxes, publicMailbox, type Mailbox } from "@/lib/email-db";
import { bad, cleanMailbox, notFound, requireEmail } from "@/lib/email-api";
import { testMailbox } from "@/lib/email-send";
import { forgetCoreMailbox } from "@/lib/email-core";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const cur = mailboxes.get((await params).id);
  if (!cur) return notFound();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const c = cleanMailbox(b, true);
  if ("error" in c) return bad(c.error);
  // A changed login is checked before it's saved
  const loginChanged = ["imapHost", "imapPort", "imapSecure", "smtpHost", "smtpPort", "smtpSecure", "username", "password"].some((k) => k in c.value);
  if (loginChanged) {
    const t = await testMailbox({ ...cur, ...c.value } as Mailbox);
    if (t.smtp || t.imap) return NextResponse.json({ error: t.smtp ?? t.imap, test: t }, { status: 400 });
  }
  if (c.value.address && mailboxes.all().some((m) => m.address === c.value.address && m.id !== cur.id)) return bad("That mailbox is already connected");
  mailboxes.update(cur.id, c.value);
  if (c.value.imapHost !== undefined && c.value.imapHost !== cur.imapHost) mailboxes.setSync(cur.id, { lastUid: 0, uidValidity: null });
  return NextResponse.json({ mailbox: publicMailbox(mailboxes.get(cur.id)!) });
}

/** Disconnects a mailbox and removes its conversations from the suite (the mail itself stays in the mailbox) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const cur = mailboxes.get((await params).id);
  if (!cur) return notFound();
  mailboxes.remove(cur.id);
  forgetCoreMailbox(cur.id);
  audit(g.user.id, "email.mailbox.remove", cur.address);
  return NextResponse.json({ ok: true });
}
