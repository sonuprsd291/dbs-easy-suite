/**
 * DBS Easy Email: sending from a connected mailbox (SMTP), keeping a copy in its Sent folder (IMAP),
 * reading new mail into the team inbox (IMAP), and the merge fields / tracking used by campaigns and sequences.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { createId } from "@paralleldrive/cuid2";
import { UPLOAD_DIR } from "@/lib/db";
import { appUrl } from "@/lib/app-url";
import { stripDesign } from "@/lib/email-blocks";
import { deadAddress, isAutoReply, parseBounce, statusIn } from "@/lib/email-bounce";
import {
  campaigns, cleanAddr, emailSettings, enrollments, mailboxes, messages, recipients, suppression, threads,
  type Attachment, type Mailbox, type Recipient, type Thread,
} from "@/lib/email-db";

export const FILE_DIR = path.join(UPLOAD_DIR, "email");
const TIMEOUTS = { connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 };

/** Messages passed to the connection in full: from then on one may be delivered, whatever happens to the connection */
const handedOver = new WeakSet<object>();
const transports = new Map<string, { key: string; t: Transporter }>();
function transport(m: Mailbox) {
  const key = `${m.smtpHost}:${m.smtpPort}:${m.smtpSecure}:${m.username}:${m.password}`;
  const hit = transports.get(m.id);
  if (hit?.key === key) return hit.t;
  const t = nodemailer.createTransport({ host: m.smtpHost, port: m.smtpPort, secure: m.smtpSecure, auth: { user: m.username, pass: m.password }, ...TIMEOUTS });
  // The message is read to its end only after the server has asked for it, never when the login or the address was refused
  t.use("stream", (mail, done) => {
    const message = mail.message, open = message.createReadStream.bind(message), raw = mail.data.raw;
    message.createReadStream = (o) => { const s = open(o); if (raw && typeof raw === "object") s.once("end", () => handedOver.add(raw)); return s; };
    done();
  });
  transports.set(m.id, { key, t });
  return t;
}
const imap = (m: Mailbox) => new ImapFlow({
  host: m.imapHost!, port: m.imapPort, secure: m.imapSecure, auth: { user: m.username, pass: m.password }, logger: false,
  connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000,
});

/** Plain words for the usual login and server problems */
function friendly(e: unknown, what: "smtp" | "imap"): string {
  const err = e as { message?: string; code?: string; responseCode?: number; authenticationFailed?: boolean; responseText?: string };
  const msg = `${err?.message ?? ""} ${err?.responseText ?? ""}`;
  if (err?.authenticationFailed || err?.code === "EAUTH" || /auth|credential|login|password|535|534/i.test(msg))
    return `The ${what === "smtp" ? "sending (SMTP)" : "reading (IMAP)"} login was refused. Check the username and password (Gmail and Outlook need an app password).`;
  if (/ENOTFOUND|EAI_AGAIN/.test(msg) || err?.code === "ENOTFOUND") return `Couldn't find that ${what.toUpperCase()} server. Check the address.`;
  if (/ETIMEDOUT|timeout|ECONNREFUSED|ECONNRESET/i.test(msg)) return `The ${what.toUpperCase()} server didn't answer. Check the server address and port (and SSL).`;
  if (/certificate|self.signed|SSL|TLS|wrong version/i.test(msg)) return `Secure connection failed. Try the other port or switch SSL ${what === "smtp" ? "(465 = SSL on, 587 = SSL off)" : "(993 = SSL on)"}.`;
  return (err?.message || "Something went wrong").slice(0, 300);
}

/** The mailbox itself can't send right now (login refused, server down, daily limit reached), so nothing is wrong with the person */
export class MailboxDown extends Error {}
function mailboxProblem(e: unknown): boolean {
  const err = e as { code?: string; responseCode?: number; command?: string; message?: string };
  if (/5\.4\.5|(daily|hourly|sending|message) (user )?(sending )?(limit|quota)|rate limit|too many (messages|emails)/i.test(err?.message ?? "") || err?.responseCode === 421) return true;
  // The server answered and refused this message
  if (err?.command === "DATA" || err?.code === "EENVELOPE" || err?.code === "EMESSAGE") return false;
  return ["EAUTH", "ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN"].includes(err?.code ?? "");
}

/** Checks both logins without sending anything */
export async function testMailbox(m: Mailbox): Promise<{ smtp: string | null; imap: string | null }> {
  const out = { smtp: null as string | null, imap: null as string | null };
  try { await transport(m).verify(); } catch (e) { out.smtp = friendly(e, "smtp"); }
  if (m.imapHost) {
    const c = imap(m);
    c.on("error", () => {});
    try { await c.connect(); await c.logout(); } catch (e) { out.imap = friendly(e, "imap"); }
  }
  return out;
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Typed text → simple HTML (paragraphs, line breaks, links) */
export function textToHtml(t: string) {
  return escapeHtml(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}
export function htmlToText(h: string) {
  return h.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr)[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "• ")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, u: string, t: string) => (t.replace(/<[^>]+>/g, "").trim() === u ? u : `${t} (${u})`))
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type OutMail = {
  to: string; cc?: string | null; bcc?: string | null; subject: string; html: string; text?: string;
  inReplyTo?: string | null; references?: string | null; attachments?: { filename: string; path?: string; content?: Buffer; contentType?: string }[];
  headers?: Record<string, string>; listUnsubscribe?: string;
  /** HTML for the copy kept in the Sent folder, when it must differ from what goes out (no read-receipt pixel) */
  keptHtml?: string;
};

/** Sends from a mailbox. Throws a plain-words error. Returns the Message-ID. */
export async function sendFrom(m: Mailbox, mail: OutMail): Promise<{ messageId: string; raw: Buffer }> {
  const domain = m.address.split("@")[1] || "localhost";
  const messageId = `<${createId()}@${domain}>`;
  const opts: SendMailOptions = {
    from: m.fromName ? { name: m.fromName, address: m.address } : m.address,
    to: mail.to, cc: mail.cc || undefined, bcc: mail.bcc || undefined, subject: mail.subject,
    html: mail.html, text: mail.text ?? htmlToText(mail.html), messageId,
    inReplyTo: mail.inReplyTo || undefined, references: mail.references || undefined,
    attachments: mail.attachments, headers: mail.headers,
    ...(mail.listUnsubscribe ? { list: { unsubscribe: { url: mail.listUnsubscribe, comment: "Unsubscribe" } }, headers: { ...mail.headers, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  };
  const date = new Date();
  const raw = await new MailComposer({ ...opts, date }).compile().build();
  try {
    await transport(m).sendMail({ envelope: { from: m.address, to: [mail.to, mail.cc, mail.bcc].filter(Boolean).join(",") }, raw });
  } catch (e) {
    // No answer after the whole message was handed over: it may have gone out, so never send it twice
    if (handedOver.has(raw) && !(e as { responseCode?: number })?.responseCode) throw new Error("The connection dropped before the mail server confirmed this email. It may have arrived, so it wasn't sent again.");
    throw mailboxProblem(e) ? new MailboxDown(friendly(e, "smtp")) : new Error(friendly(e, "smtp"));
  }
  // The returned copy is the one filed in Sent
  const kept = mail.keptHtml != null ? await new MailComposer({ ...opts, date, html: mail.keptHtml }).compile().build() : raw;
  return { messageId, raw: kept };
}

/** Keeps a copy in the mailbox's Sent folder so it shows in their normal email app too (best effort) */
export async function copyToSent(m: Mailbox, raw: Buffer) {
  if (!m.imapHost) return;
  const c = imap(m);
  c.on("error", () => {});
  try {
    await c.connect();
    let folder = m.sentFolder;
    if (!folder) {
      const list = await c.list();
      folder = list.find((f) => f.specialUse === "\\Sent")?.path ?? list.find((f) => /^(inbox\.)?sent( (items|mail|messages))?$/i.test(f.path))?.path ?? null;
      if (folder) mailboxes.setSync(m.id, { sentFolder: folder });
    }
    if (folder) await c.append(folder, raw, ["\\Seen"]);
    await c.logout();
  } catch { try { await c.logout(); } catch { /* gone */ } }
}

// ── reading new mail ─────────────────────────────────────────────────────────

const addrList = (a: AddressObject | AddressObject[] | undefined) => (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value).filter((v) => v.address);
const syncing = new Set<string>();

function saveFile(name: string, mime: string, content: Buffer): Attachment {
  fs.mkdirSync(FILE_DIR, { recursive: true });
  const file = `${createId()}${path.extname(name || "").slice(0, 10).replace(/[^.\w]/g, "")}`;
  fs.writeFileSync(path.join(FILE_DIR, file), content);
  return { name: (name || "file").slice(0, 200), mime: mime || "application/octet-stream", size: content.length, file };
}

export type NewMailHook = (t: Thread, from: string) => void;

/** Fetches new messages from a mailbox's INBOX into the team inbox. First run: the last 14 days (up to 200). */
export async function syncMailbox(m: Mailbox, onNew?: NewMailHook): Promise<{ added: number; error: string | null }> {
  if (!m.imapHost || !m.sync || syncing.has(m.id)) return { added: 0, error: null };
  syncing.add(m.id);
  const c = imap(m);
  c.on("error", () => {});
  let added = 0, lastUid = m.lastUid;
  try {
    await c.connect();
    const lock = await c.getMailboxLock("INBOX");
    try {
      const box = c.mailbox as { uidValidity?: bigint | number; uidNext?: number } | false;
      const validity = box && box.uidValidity != null ? String(box.uidValidity) : null;
      let range: string | { since: Date };
      if (!m.uidValidity || validity !== m.uidValidity || !lastUid) {
        // First look (or the server renumbered its mail): recent mail only
        const since = new Date(Date.now() - 14 * 86_400_000);
        const uids = (await c.search({ since }, { uid: true })) || [];
        const pick = uids.slice(-200);
        range = pick.length ? pick.join(",") : "";
        lastUid = 0;
        if (!pick.length) { lastUid = box && box.uidNext ? box.uidNext - 1 : 0; }
      } else {
        range = `${lastUid + 1}:*`;
      }
      if (range) {
        for await (const msg of c.fetch(range, { uid: true, source: true, internalDate: true }, { uid: true })) {
          if (!msg.source || msg.uid <= m.lastUid && m.uidValidity === validity) continue;
          lastUid = Math.max(lastUid, msg.uid);
          try { if (await storeIncoming(m, msg.source, msg.uid, msg.internalDate ? new Date(msg.internalDate).toISOString() : null, onNew)) added++; }
          catch (e) { console.warn("[email] could not read a message", m.address, msg.uid, e instanceof Error ? e.message : e); }
        }
      }
      mailboxes.setSync(m.id, { lastUid, uidValidity: validity, error: null });
    } finally { lock.release(); }
    await c.logout();
    return { added, error: null };
  } catch (e) {
    const error = friendly(e, "imap");
    mailboxes.setSync(m.id, { lastUid, error });
    try { await c.logout(); } catch { /* gone */ }
    return { added, error };
  } finally { syncing.delete(m.id); }
}

/**
 * A delivery failure for a campaign or automated email: marks that person as bounced, and blocks the address if it's
 * dead. Only notices quoting a Message-ID we sent count, so nobody can get an address blocked with a made-up one.
 * Failures of ordinary mail stay in the inbox, where the sender needs to see them.
 */
function handleBounce(source: Buffer): boolean {
  const b = parseBounce(source.subarray(0, 512 * 1024).toString("latin1"));
  if (!b) return false;
  const r = recipients.byMessageIds(b.messageIds);
  if (!r) return false;
  if (r.status !== "bounced") {
    recipients.bounced(r.id, b.reason);
    if (b.dead) { suppression.add(r.email, "bounced"); enrollments.stopFor(r.email, "bounced"); }
    if (r.campaignId) guardCampaign(r.campaignId);
  }
  return true;
}
/** Too many dead addresses gets the whole mailbox marked as a spammer, so the campaign stops and waits for a person */
const BOUNCE_MIN = 10, BOUNCE_SHARE = 0.08;
function guardCampaign(id: string) {
  const c = campaigns.get(id);
  if (c?.status !== "sending") return;
  const s = campaigns.stats(id);
  if (s.bounced < BOUNCE_MIN || s.bounced / s.sent < BOUNCE_SHARE) return;
  campaigns.setStatus(id, "paused");
  campaigns.setNote(id, `Paused: ${s.bounced} of ${s.sent} emails bounced. Clean up the list before you resume, or your emails may start going to spam.`);
}

/** One raw message into its thread. Returns false when we already have it. */
export async function storeIncoming(m: Mailbox, source: Buffer, uid: number | null, internalDate: string | null, onNew?: NewMailHook): Promise<boolean> {
  if (handleBounce(source)) return false;
  const p = await simpleParser(source, { skipImageLinks: true });
  const messageId = p.messageId ?? null;
  if (messages.exists(m.id, messageId)) return false;
  const from = addrList(p.from)[0];
  const fromAddr = cleanAddr(from?.address);
  if (!fromAddr) return false;
  // Our own mail (sent from another app and copied in): file it as outbound in the thread with the person it went to
  const ours = fromAddr === m.address;
  const to = addrList(p.to), cc = addrList(p.cc);
  const peer = ours ? cleanAddr(to[0]?.address) : fromAddr;
  if (!peer) return false;
  const peerName = ours ? to[0]?.name || null : from?.name || null;
  const refs = [...(Array.isArray(p.references) ? p.references : p.references ? [p.references] : []), ...(p.inReplyTo ? [p.inReplyTo] : [])];
  const at = (p.date ?? (internalDate ? new Date(internalDate) : new Date())).toISOString();
  const subject = p.subject ?? "";
  const t = threads.find(m.id, peer, subject, refs) ?? threads.create(m.id, peer, peerName, subject, at);
  const atts = (p.attachments ?? []).filter((a) => a.contentDisposition !== "inline" || !a.cid).slice(0, 20).filter((a) => a.size < 25 * 1024 * 1024)
    .map((a) => saveFile(a.filename ?? "file", a.contentType, a.content));
  // Inline pictures go in as data so the message shows as sent
  let html = typeof p.html === "string" ? p.html : null;
  if (html) for (const a of p.attachments ?? []) if (a.cid && a.size < 2 * 1024 * 1024) html = html.split(`cid:${a.cid}`).join(`data:${a.contentType};base64,${a.content.toString("base64")}`);
  messages.add(t, {
    messageId, inReplyTo: p.inReplyTo ?? null, refs: refs.join(" ") || null, direction: ours ? "outbound" : "inbound",
    fromAddr, fromName: from?.name || null, toAddr: to.map((x) => x.address).join(", ") || null, cc: cc.map((x) => x.address).join(", ") || null,
    subject, text: p.text ?? (html ? htmlToText(html) : ""), html, attachments: atts, uid, sentBy: null, status: ours ? "sent" : "received", error: null, kind: "mail", createdAt: at,
  });
  if (!ours) {
    // Someone wrote back (an out-of-office doesn't count): stop their follow-up sequences, and note which email they answered
    if (!isAutoReply(p.headers)) {
      enrollments.stopFor(fromAddr, "replied");
      // Loaded when needed: it knows both marketing apps, and one of them uses this file
      void import("@/lib/marketing/journeys").then((j) => j.repliedOn("email", fromAddr)).catch((e) => console.warn("[journeys]", e));
      const r = recipients.byMessageIds(refs);
      if (r && r.email === fromAddr) recipients.replied(r.id, at);
    }
    onNew?.(threads.get(t.id)!, fromAddr);
  }
  return true;
}

// ── merge fields and tracking (campaigns, sequences) ─────────────────────────

export type Person = { email: string; name?: string | null; company?: string | null; [k: string]: string | null | undefined };
const firstName = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] ?? "";
/** {{first_name}}, {{name}}, {{email}}, {{company}} and any extra values given; {{first_name|there}} gives a fallback */
export function merge(s: string, p: Person, html: boolean) {
  const vals: Record<string, string> = { first_name: firstName(p.name), name: p.name ?? "", email: p.email, company: p.company ?? "" };
  for (const [k, v] of Object.entries(p)) if (v != null && !(k in vals)) vals[k] = String(v);
  return s.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (_m, k: string, fb?: string) => {
    const v = vals[k.toLowerCase()] || fb?.trim() || "";
    return html ? escapeHtml(v) : v;
  });
}

const secret = () => process.env.SESSION_SECRET || process.env.AUTH_SECRET || "dbs-email";
const sign = (s: string) => crypto.createHmac("sha256", secret()).update(s).digest("base64url").slice(0, 16);
export const clickUrl = (token: string, url: string) => `${appUrl()}/api/e/c/${token}?u=${encodeURIComponent(url)}&s=${sign(token + url)}`;
export const checkClick = (token: string, url: string, s: string) => sign(token + url) === s;
export const unsubscribeUrl = (token: string) => `${appUrl()}/e/u/${token}`;

/** A campaign/sequence body ready to send to one person: merged, links tracked, open pixel, unsubscribe footer */
export function renderFor(body: string, subject: string, p: Person, r: Recipient) {
  const s = emailSettings();
  let html = merge(stripDesign(body), p, true);
  if (s.trackClicks) html = html.replace(/href="(https?:\/\/[^"]+)"/gi, (_m, u: string) => `href="${escapeHtml(clickUrl(r.token, u.replace(/&amp;/g, "&")))}"`);
  const unsub = unsubscribeUrl(r.token);
  const footer = `<div style="margin-top:28px;padding-top:12px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:1.5">${s.footer ? `${textToHtml(s.footer)}` : ""}${s.address ? `<p style="margin:4px 0">${escapeHtml(s.address)}</p>` : ""}<p style="margin:4px 0">Don't want these emails? <a href="${unsub}" style="color:#6b7280">Unsubscribe</a></p></div>`;
  const pixel = s.trackOpens ? `<img src="${appUrl()}/api/e/o/${r.token}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : "";
  html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;max-width:640px">${html}${footer}${pixel}</div>`;
  return { html, subject: merge(subject, p, false), unsub: `${appUrl()}/api/e/u/${r.token}` };
}

/** Sends one tracked marketing / sequence email. Skips suppressed addresses. Returns the problem when the mailbox itself is down. */
export async function sendTracked(m: Mailbox, body: string, subject: string, p: Person, r: Recipient): Promise<"sent" | "skipped" | "failed" | MailboxDown> {
  if (suppression.has(p.email)) { recipients.done(r.id, "skipped", "Unsubscribed or bounced earlier"); return "skipped"; }
  const out = renderFor(body, subject, p, r);
  try {
    const { messageId } = await sendFrom(m, { to: p.name ? `"${p.name.replace(/"/g, "")}" <${p.email}>` : p.email, subject: out.subject, html: out.html, listUnsubscribe: out.unsub });
    recipients.done(r.id, "sent", null, messageId);
    return "sent";
  } catch (e) {
    // The person stays in the queue
    if (e instanceof MailboxDown) return e;
    const msg = e instanceof Error ? e.message : "Couldn't send";
    recipients.done(r.id, "failed", msg);
    // A hard bounce at send time (mailbox doesn't exist) stops future sends to it
    if (deadAddress(statusIn(msg), msg)) suppression.add(p.email, "bounced");
    return "failed";
  }
}

