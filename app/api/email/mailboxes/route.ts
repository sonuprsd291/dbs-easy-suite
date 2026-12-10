import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { mailboxes, publicMailbox } from "@/lib/email-db";
import { bad, cleanMailbox, requireEmail } from "@/lib/email-api";
import { testMailbox } from "@/lib/email-send";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ mailboxes: mailboxes.all().map(publicMailbox) });
}

/** Connects a mailbox. Both logins are checked first; nothing is saved if they fail. */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const c = cleanMailbox(b, false);
  if ("error" in c) return bad(c.error);
  const v = c.value as Parameters<typeof mailboxes.create>[0];
  if (mailboxes.all().some((m) => m.address === v.address)) return bad("That mailbox is already connected");
  const probe = { ...v, id: "probe", imapPort: v.imapPort ?? 993, imapSecure: v.imapSecure ?? true, smtpPort: v.smtpPort ?? 465, smtpSecure: v.smtpSecure ?? true } as Parameters<typeof testMailbox>[0];
  const t = await testMailbox(probe);
  if (t.smtp || t.imap) return NextResponse.json({ error: t.smtp ?? t.imap, test: t }, { status: 400 });
  const m = mailboxes.create(v);
  audit(g.user.id, "email.mailbox.add", m.address);
  return NextResponse.json({ mailbox: publicMailbox(m) }, { status: 201 });
}
