import db from "@/lib/db";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { getBrand } from "@/lib/config";

export type EmailEvent = "lead" | "message";

const prefKey = (userId: string, event: EmailEvent) => `notify.email.${event}.${userId}`;

export function getEmailPrefs(userId: string): Record<EmailEvent, boolean> {
  return { lead: db.settings.get(prefKey(userId, "lead")) === "1", message: db.settings.get(prefKey(userId, "message")) === "1" };
}

export function setEmailPref(userId: string, event: EmailEvent, on: boolean) {
  db.settings.set(prefKey(userId, event), on ? "1" : "0");
}

// One email per conversation per 5 minutes, so a chatty customer doesn't flood inboxes
const lastSent = new Map<string, number>();
const THROTTLE_MS = 5 * 60 * 1000;

/** Emails every active team member who turned this alert on. Never throws. */
export async function emailTeam(
  event: EmailEvent,
  msg: { subject: string; lines: string[]; path?: string; throttleKey?: string }
) {
  try {
    if (!isMailConfigured()) return;
    if (msg.throttleKey) {
      const now = Date.now();
      if (now - (lastSent.get(msg.throttleKey) ?? 0) < THROTTLE_MS) return;
      lastSent.set(msg.throttleKey, now);
    }
    const to = db.user.findAll().filter((u) => u.active && getEmailPrefs(u.id)[event]).map((u) => u.email);
    if (to.length === 0) return;

    const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
    const link = base && msg.path ? `${base}${msg.path}` : "";
    const brand = getBrand().name;
    const text = [...msg.lines, ...(link ? ["", `Open: ${link}`] : []), "", `— ${brand}`].join("\n");
    const html =
      `<div style="font-family:system-ui,sans-serif;font-size:14px;color:#111">` +
      msg.lines.map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`).join("") +
      (link ? `<p style="margin:16px 0"><a href="${escapeHtml(link)}" style="background:#2563eb;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none">Open in ${escapeHtml(brand)}</a></p>` : "") +
      `<p style="color:#888;font-size:12px;margin-top:20px">You get this because email alerts are on in your account settings.</p></div>`;
    await sendMail({ to, subject: msg.subject, text, html });
  } catch (err) {
    console.warn("[email] notification failed:", err instanceof Error ? err.message : err);
  }
}
