/** DBS Easy Email: writing a reply or a new email from the team inbox (typed text + files from a form). */
import fs from "node:fs";
import path from "node:path";
import { createId } from "@paralleldrive/cuid2";
import { cleanAddr, isEmail, messages, threads, type Attachment, type Mailbox, type Thread } from "@/lib/email-db";
import { copyToSent, escapeHtml, FILE_DIR, sendFrom, textToHtml } from "@/lib/email-send";

const stripBuf = (f: Attachment & { buf: Buffer }): Attachment => ({ name: f.name, mime: f.mime, size: f.size, file: f.file });
const MAX_FILE = 15 * 1024 * 1024, MAX_TOTAL = 20 * 1024 * 1024;

/** "a@x.com, B <b@y.com>" → clean list; null when any address is bad */
export function addresses(v: unknown): string[] | null {
  const parts = String(v ?? "").split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((x) => cleanAddr(/<([^>]+)>/.exec(x)?.[1] ?? x));
  return parts.every(isEmail) ? [...new Set(parts)] : null;
}

/** Files from a form, saved for the record. Errors in plain words. */
export async function filesFrom(form: FormData): Promise<{ error: string } | { files: (Attachment & { buf: Buffer })[] }> {
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f && f.size > 0).slice(0, 10);
  let total = 0;
  const out: (Attachment & { buf: Buffer })[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE) return { error: `${f.name} is bigger than 15 MB` };
    total += f.size;
    if (total > MAX_TOTAL) return { error: "Attachments can be up to 20 MB in all" };
    const buf = Buffer.from(await f.arrayBuffer());
    fs.mkdirSync(FILE_DIR, { recursive: true });
    const file = `${createId()}${path.extname(f.name).slice(0, 10).replace(/[^.\w]/g, "")}`;
    fs.writeFileSync(path.join(FILE_DIR, file), buf);
    out.push({ name: f.name.slice(0, 200), mime: f.type || "application/octet-stream", size: f.size, file, buf });
  }
  return { files: out };
}

/** Sends typed text from a mailbox into a thread (new or existing) and records it. */
export async function sendInThread(m: Mailbox, t: Thread, o: { to: string[]; cc: string[]; subject: string; text: string; files: (Attachment & { buf: Buffer })[]; by: string; reply: boolean }) {
  const history = messages.ofThread(t.id).filter((x) => x.kind === "mail");
  const last = [...history].reverse().find((x) => x.direction === "inbound") ?? history[history.length - 1];
  const refs = last ? [last.refs, last.messageId].filter(Boolean).join(" ") : null;
  const sig = m.signature ? `<br>${textToHtml(m.signature)}` : "";
  const quote = o.reply && last ? `<br><div style="color:#6b7280">On ${new Date(last.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}, ${escapeHtml(last.fromName || last.fromAddr)} wrote:</div><blockquote style="margin:0 0 0 8px;padding-left:10px;border-left:2px solid #e5e7eb;color:#4b5563">${last.html || textToHtml(last.text ?? "")}</blockquote>` : "";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">${textToHtml(o.text)}${sig}${quote}</div>`;
  const at = new Date().toISOString();
  try {
    const sent = await sendFrom(m, {
      to: o.to.join(", "), cc: o.cc.join(", ") || null, subject: o.subject, html, text: o.text + (m.signature ? `\n\n${m.signature}` : ""),
      inReplyTo: o.reply ? last?.messageId ?? null : null, references: o.reply ? refs : null,
      attachments: o.files.map((f) => ({ filename: f.name, content: f.buf, contentType: f.mime })),
    });
    void copyToSent(m, sent.raw);
    return messages.add(t, {
      messageId: sent.messageId, inReplyTo: o.reply ? last?.messageId ?? null : null, refs: o.reply ? refs : null, direction: "outbound", fromAddr: m.address, fromName: m.fromName,
      toAddr: o.to.join(", "), cc: o.cc.join(", ") || null, subject: o.subject, text: o.text, html, attachments: o.files.map(stripBuf),
      uid: null, sentBy: o.by, status: "sent", error: null, kind: "mail", createdAt: at,
    });
  } catch (e) {
    const msg = messages.add(t, {
      messageId: null, inReplyTo: null, refs: null, direction: "outbound", fromAddr: m.address, fromName: m.fromName, toAddr: o.to.join(", "), cc: o.cc.join(", ") || null,
      subject: o.subject, text: o.text, html, attachments: o.files.map(stripBuf), uid: null, sentBy: o.by, status: "failed",
      error: e instanceof Error ? e.message : "Couldn't send", kind: "mail", createdAt: at,
    });
    return msg;
  }
}

export const newThreadFor = (m: Mailbox, to: string, subject: string) => threads.create(m.id, to, null, subject, new Date().toISOString());
