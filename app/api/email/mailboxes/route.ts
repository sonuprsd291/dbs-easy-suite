import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { mailboxes, publicMailbox } from "@/lib/email-db";
import { bad, cleanMailbox, requireEmail } from "@/lib/email-api";
import { testMailbox } from "@/lib/email-send";
import { imapFor } from "@/lib/email-core";
import { detectMail } from "@/lib/mail-detect";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ mailboxes: mailboxes.all().map(publicMailbox) });
}

type Probe = Parameters<typeof testMailbox>[0];

/**
 * Connects a mailbox. Both logins are checked first; nothing is saved if they fail.
 * With `auto`, only the address and password are needed: the servers are worked out from the address and tried in turn.
 */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  let servers: { smtpHost: string; smtpPort: number; smtpSecure: boolean; imapHost: string }[] = [];
  if (b.auto) {
    const info = await detectMail(String(b.address ?? ""));
    if (!info) return bad("Enter the email address, like info@yourbusiness.com");
    servers = info.servers.map((s) => ({ smtpHost: s.host, smtpPort: s.port, smtpSecure: s.port === 465, imapHost: imapFor(s.host) }));
    Object.assign(b, servers[0], { imapPort: 993, imapSecure: true });
  }
  const c = cleanMailbox(b, false);
  if ("error" in c) return bad(c.error);
  const v = c.value as Parameters<typeof mailboxes.create>[0];
  if (mailboxes.all().some((m) => m.address === v.address)) return bad("That mailbox is already connected");
  const base = { ...v, id: "probe", imapPort: v.imapPort ?? 993, imapSecure: v.imapSecure ?? true, smtpPort: v.smtpPort ?? 465, smtpSecure: v.smtpSecure ?? true } as Probe;
  let t = await testMailbox(base), used = base;
  // Auto: a server that didn't answer may just be the wrong guess; a refused login won't get better elsewhere
  for (const s of servers.slice(1)) {
    if (!t.smtp || /refused/.test(t.smtp)) break;
    used = { ...base, ...s };
    t = await testMailbox(used);
  }
  if (t.smtp || t.imap) return NextResponse.json({ error: t.smtp ?? t.imap, test: t, tried: { smtpHost: used.smtpHost, smtpPort: used.smtpPort, imapHost: used.imapHost } }, { status: 400 });
  const m = mailboxes.create({ ...v, smtpHost: used.smtpHost, smtpPort: used.smtpPort, smtpSecure: used.smtpSecure, imapHost: used.imapHost });
  audit(g.user.id, "email.mailbox.add", m.address);
  return NextResponse.json({ mailbox: publicMailbox(m) }, { status: 201 });
}
