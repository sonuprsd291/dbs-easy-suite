/**
 * The email already set up for the whole suite (Settings → Email) becomes the first Email mailbox, so nobody types
 * the same login twice. SMTP logins are reused as they are, with the reading (IMAP) server worked out from the
 * sending one. Microsoft / Zoho one-click sign-ins can't read mail over IMAP, so for those only the address is offered.
 */
import db from "@/lib/db";
import { getMicrosoftMail, getSmtpConfig, getZohoMail } from "@/lib/mailer";
import { mailboxes, type Mailbox } from "@/lib/email-db";
import { testMailbox } from "@/lib/email-send";

const LINK_KEY = "email.coreMailbox";

export type CoreMail = { address: string; name: string; kind: "smtp" | "microsoft" | "zoho" };

const parseFrom = (from: string, fallback: string) => {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].trim(), address: m[2].trim().toLowerCase() } : { name: "", address: (from || fallback).trim().toLowerCase() };
};

/** The reading server that goes with a sending server */
export function imapFor(smtpHost: string): string {
  const h = smtpHost.toLowerCase();
  if (h === "smtp.office365.com" || h === "smtp-mail.outlook.com") return "outlook.office365.com";
  if (h === "smtpout.secureserver.net") return "imap.secureserver.net";
  if (h.startsWith("smtp.")) return `imap.${h.slice(5)}`;
  if (h.startsWith("smtpout.")) return `imap.${h.slice(8)}`;
  return h; // mail.<domain>, mail.privateemail.com, cPanel hosts: one server for both
}

/** The suite's email, if one is set up */
export function coreMail(): CoreMail | null {
  const ms = getMicrosoftMail();
  if (ms) return { address: ms.email.toLowerCase(), name: ms.name || "", kind: "microsoft" };
  const z = getZohoMail();
  if (z) return { address: z.email.toLowerCase(), name: "", kind: "zoho" };
  const c = getSmtpConfig();
  if (!c.host || !c.user || !c.pass) return null;
  const f = parseFrom(c.from, c.user);
  return f.address.includes("@") ? { ...f, kind: "smtp" } : null;
}

/** The suite's email when it isn't an Email mailbox yet (and wasn't removed from Email on purpose) */
export function coreToOffer(): CoreMail | null {
  const c = coreMail();
  if (!c) return null;
  if (mailboxes.all().some((m) => m.address === c.address)) return null;
  if (db.settings.get(LINK_KEY) === "removed") return null;
  return c;
}

/** Adds the suite's SMTP email as a mailbox. If reading doesn't work, it is added to send only. */
export async function linkCoreMailbox(): Promise<{ mailbox?: Mailbox; readError?: string | null; error?: string }> {
  const core = coreMail();
  if (!core) return { error: "No email is set up in Settings → Email" };
  if (core.kind !== "smtp") return { error: "The Settings email uses a sign-in button, which can't read mail. Connect it here with its password." };
  if (mailboxes.all().some((m) => m.address === core.address)) return { error: "That mailbox is already connected" };
  const c = getSmtpConfig();
  const imapHost = imapFor(c.host);
  const v = {
    name: core.name || core.address.split("@")[0], address: core.address, fromName: core.name || null,
    smtpHost: c.host, smtpPort: c.port, smtpSecure: c.secure, imapHost, imapPort: 993, imapSecure: true,
    username: c.user, password: c.pass,
  };
  const t = await testMailbox({ ...v, id: "probe" } as Mailbox);
  if (t.smtp) return { error: t.smtp };
  const m = mailboxes.create({ ...v, imapHost: t.imap ? null : imapHost, sync: !t.imap });
  db.settings.set(LINK_KEY, m.id);
  return { mailbox: m, readError: t.imap };
}

/** Settings → Email saved a new SMTP login: keep the linked mailbox on the same login */
export function syncCoreMailbox() {
  const id = db.settings.get(LINK_KEY);
  if (!id || id === "removed") return;
  const m = mailboxes.get(id);
  const c = getSmtpConfig();
  if (!m || !c.host || !c.pass) return;
  const f = parseFrom(c.from, c.user);
  mailboxes.update(id, { smtpHost: c.host, smtpPort: c.port, smtpSecure: c.secure, username: c.user, password: c.pass, address: f.address || m.address });
}

/** A linked mailbox was removed from Email: don't add it back */
export function forgetCoreMailbox(id: string) {
  if (db.settings.get(LINK_KEY) === id) db.settings.set(LINK_KEY, "removed");
}
