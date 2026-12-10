import { NextRequest, NextResponse } from "next/server";
import { mailboxes, type Mailbox } from "@/lib/email-db";
import { bad, cleanMailbox, requireEmail } from "@/lib/email-api";
import { testMailbox } from "@/lib/email-send";

/** Checks the logins without saving. With `id`, a blank password uses the saved one. */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const saved = typeof b.id === "string" ? mailboxes.get(b.id) : null;
  const c = cleanMailbox({ ...b, password: b.password || saved?.password }, false);
  if ("error" in c) return bad(c.error);
  const m = { ...(saved ?? {}), ...c.value, id: saved?.id ?? "probe" } as Mailbox;
  m.imapPort ??= 993; m.smtpPort ??= 465; m.imapSecure ??= true; m.smtpSecure ??= true;
  const t = await testMailbox(m);
  return NextResponse.json({ ok: !t.smtp && !t.imap, ...t });
}
