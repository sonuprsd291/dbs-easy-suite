import nodemailer from "nodemailer";
import db from "@/lib/db";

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

/** Sends one email. Throws a readable Error when SMTP isn't set up or the server refuses. */
export async function sendMail(opts: { to?: string | string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; html?: string; replyTo?: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] }) {
  const c = getSmtpConfig();
  if (!c.host || !c.from) throw new Error("Email isn't set up yet. An admin can add SMTP details in Core settings → Email & push.");
  const transport = nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.secure,
    ...(c.user ? { auth: { user: c.user, pass: c.pass } } : {}),
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  try {
    return await transport.sendMail({ from: c.from, to: opts.to, cc: opts.cc, bcc: opts.bcc, subject: opts.subject, text: opts.text, html: opts.html, ...(opts.replyTo ? { replyTo: opts.replyTo } : {}), ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) });
  } finally {
    transport.close();
  }
}
