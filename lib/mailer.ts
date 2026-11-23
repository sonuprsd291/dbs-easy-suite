import nodemailer from "nodemailer";
import db from "@/lib/db";
import { recordEmail } from "@/lib/email-log";

function setting(key: string, env: string, fallback = ""): string {
  try { return db.settings.get(key) || process.env[env] || fallback; } catch { return process.env[env] || fallback; }
}

export function getSmtpConfig() {
  const user = setting("smtp.user", "SMTP_USER");
  const port = Number(setting("smtp.port", "SMTP_PORT", "587")) || 587;
  return {
    host: setting("smtp.host", "SMTP_HOST"),
    port,
    secure: setting("smtp.secure", "SMTP_SECURE", port === 465 ? "true" : "false") === "true",
    user,
    pass: setting("smtp.pass", "SMTP_PASS"),
    from: setting("smtp.from", "SMTP_FROM", user),
  };
}

export function isMailConfigured(): boolean {
  const c = getSmtpConfig();
  return !!(c.host && c.from);
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type MailOptions = {
  to?: string | string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
};

const addresses = (value?: string | string[]) => Array.isArray(value) ? value.join(", ") : value ?? "";

function smtpError(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  if (code === "EAUTH") return "SMTP authentication failed.";
  if (code === "EENVELOPE") return "The mail server rejected the sender or recipients.";
  if (code === "EMESSAGE") return "The mail server rejected the message.";
  if (code === "ETIMEDOUT") return "The mail server took too long to respond.";
  if (code === "ECONNECTION" || code === "ESOCKET" || code === "EDNS") return "Could not connect to the mail server.";
  return "The mail server could not accept the email.";
}

/** Sends one email. Throws a readable Error when SMTP isn't set up or the server refuses. */
export async function sendMail(opts: MailOptions) {
  const c = getSmtpConfig();
  const metadata = {
    subject: opts.subject,
    to: addresses(opts.to), cc: addresses(opts.cc), bcc: addresses(opts.bcc),
    attachments: opts.attachments?.map(file => file.filename).join(", ") ?? "",
    preview: opts.text.slice(0, 2000).replace(/https?:\/\/[^\s<>]+/gi, "[link hidden]").slice(0, 600),
  };
  const configured = !!(c.host && c.from);
  try {
    if (!configured) throw new Error("Email isn't set up yet. An admin can add SMTP details in Core settings → Email & push.");
    const transport = nodemailer.createTransport({
      host: c.host, port: c.port, secure: c.secure,
      ...(c.user ? { auth: { user: c.user, pass: c.pass } } : {}),
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    });
    try {
      const sent = await transport.sendMail({ from: c.from, to: opts.to, cc: opts.cc, bcc: opts.bcc, subject: opts.subject, text: opts.text, html: opts.html, ...(opts.replyTo ? { replyTo: opts.replyTo } : {}), ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) });
      const status = !sent.accepted.length ? "failed" : sent.rejected.length ? "partial" : "accepted";
      recordEmail({ ...metadata, status, accepted: addresses(sent.accepted), rejected: addresses(sent.rejected),
        error: sent.rejected.length ? "The mail server rejected one or more recipients." : "" });
      return sent;
    } finally {
      transport.close();
    }
  } catch (error) {
    recordEmail({ ...metadata, status: "failed", accepted: "", rejected: "",
      error: configured ? smtpError(error) : "Email is not configured." });
    throw error;
  }
}
