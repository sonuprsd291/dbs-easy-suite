import nodemailer from "nodemailer";
import db from "@/lib/db";
import { recordEmail } from "@/lib/email-log";
import { accessToken as connectAccessToken } from "@/lib/connect";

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

/** Outlook / Microsoft 365 connected with "Continue with Microsoft" (through the DBS connect service) */
export function getMicrosoftMail() {
  const on = setting("mail.provider", "MAIL_PROVIDER") === "microsoft";
  const refreshToken = setting("mail.msRefreshToken", "MAIL_MS_REFRESH_TOKEN");
  return on && refreshToken ? { refreshToken, email: setting("mail.msEmail", "MAIL_MS_EMAIL"), name: setting("mail.msName", "MAIL_MS_NAME") } : null;
}

export function isMailConfigured(): boolean {
  if (getMicrosoftMail()) return true;
  const c = getSmtpConfig();
  return !!(c.host && c.from);
}

const graphRecipients = (v?: string | string[]) =>
  (Array.isArray(v) ? v : (v ?? "").split(",")).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(.*)<([^>]+)>\s*$/.exec(x);
    return { emailAddress: m ? { name: m[1].trim().replace(/^"|"$/g, ""), address: m[2].trim() } : { address: x } };
  });

/** Sends through Microsoft Graph as the connected mailbox. Graph accepts it or throws; it doesn't report per-recipient results. */
async function sendViaMicrosoft(ms: NonNullable<ReturnType<typeof getMicrosoftMail>>, opts: MailOptions) {
  const token = await connectAccessToken("microsoft", ms.refreshToken, (rt) => db.settings.set("mail.msRefreshToken", rt));
  const message = {
    subject: opts.subject,
    body: opts.html ? { contentType: "HTML", content: opts.html } : { contentType: "Text", content: opts.text },
    toRecipients: graphRecipients(opts.to), ccRecipients: graphRecipients(opts.cc), bccRecipients: graphRecipients(opts.bcc),
    ...(opts.replyTo ? { replyTo: graphRecipients(opts.replyTo) } : {}),
    ...(opts.attachments?.length ? { attachments: opts.attachments.map((a) => ({
      "@odata.type": "#microsoft.graph.fileAttachment", name: a.filename, contentType: a.contentType || "application/octet-stream", contentBytes: a.content.toString("base64"),
    })) } : {}),
  };
  const r = await fetch(`${process.env.MS_GRAPH_API || "https://graph.microsoft.com/v1.0"}/me/sendMail`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, saveToSentItems: true }), signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) {
    const d = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw Object.assign(new Error(d.error?.message || `Outlook refused the email (${r.status})`), { ms: true });
  }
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
  const ms = getMicrosoftMail();
  if (ms) {
    try {
      await sendViaMicrosoft(ms, opts);
      const all = [opts.to, opts.cc, opts.bcc].flatMap((v) => graphRecipients(v).map((x) => x.emailAddress.address));
      recordEmail({ ...metadata, status: "accepted", accepted: all.join(", "), rejected: "", error: "" });
      return { accepted: all, rejected: [] as string[], messageId: "", response: "Sent with Outlook" };
    } catch (error) {
      recordEmail({ ...metadata, status: "failed", accepted: "", rejected: "", error: error instanceof Error ? `Outlook: ${error.message}`.slice(0, 300) : "Outlook could not send the email." });
      throw error;
    }
  }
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
