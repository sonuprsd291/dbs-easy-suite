/**
 * Notices from the DBS connect service about this install's Meta events: it couldn't reach this Suite for a while
 * (events were held and are now delivered), or some events couldn't be delivered at all. The admins get a bell item
 * and, when email is set up, an email. The relay also answers with the admins' addresses, so the connect service can
 * email them itself while this Suite is down.
 */
import db from "@/lib/db";
import { notify } from "@/lib/notifications";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { getBrand } from "@/lib/config";
import { appUrl } from "@/lib/app-url";

export type ConnectNotice =
  | { kind: "recovered"; since?: string; until?: string; held?: number; dropped?: number }
  | { kind: "failed"; count?: number; reason?: string; at?: string };

const admins = () => db.user.findAll().filter((u) => u.active && u.role === "admin");

/** Admin addresses for the connect service's own alerts (it emails them when this Suite can't be reached) */
export const alertEmails = () => admins().map((u) => u.email).filter(Boolean).slice(0, 10);

const ist = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d.getTime()) ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
};
const num = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));

function message(n: ConnectNotice): { title: string; lines: string[] } | null {
  const lost = "New Instant Form leads can be fetched again: Settings → Meta → Lead form mapping → Fetch missed leads. Messages and comments that were lost will not appear here; check them in Meta Business Suite.";
  if (n.kind === "recovered") {
    const dropped = num(n.dropped);
    return {
      title: "DBS Connect couldn't reach this Suite for a while",
      lines: [
        `Facebook, Instagram and WhatsApp events couldn't be delivered from ${ist(n.since) || "earlier"} to ${ist(n.until) || "now"}, probably because this server was down or restarting.`,
        `${num(n.held)} event(s) were held and have now been delivered. Nothing is needed from you.`,
        ...(dropped ? [`${dropped} event(s) waited too long and couldn't be delivered.`, lost] : []),
      ],
    };
  }
  if (n.kind === "failed") {
    return {
      title: "Some Facebook / WhatsApp events couldn't be delivered",
      lines: [`${num(n.count) || 1} event(s) from DBS Connect couldn't be handled by this Suite${n.at ? ` (latest received ${ist(n.at)})` : ""}.`, ...(n.reason ? [`Reason: ${String(n.reason).slice(0, 200)}.`] : []), lost],
    };
  }
  return null;
}

/** Bell item for every admin, plus an email when this Suite can send mail. Never throws. */
export async function handleConnectNotice(n: ConnectNotice) {
  const m = message(n);
  if (!m) return;
  const people = admins();
  await notify(people.map((u) => u.id), { kind: "system", title: m.title, body: m.lines.join(" ").slice(0, 480), url: "/settings#meta" });
  try {
    if (!isMailConfigured() || !people.length) return;
    const link = appUrl() ? `${appUrl()}/settings#meta` : "";
    const brand = getBrand().name;
    await sendMail({
      to: people.map((u) => u.email),
      subject: m.title,
      text: [...m.lines, ...(link ? ["", `Open: ${link}`] : []), "", `— ${brand}`].join("\n"),
      html: `<div style="font-family:system-ui,sans-serif;font-size:14px;color:#111">${m.lines.map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`).join("")}${link ? `<p style="margin:16px 0"><a href="${escapeHtml(link)}">Open ${escapeHtml(brand)}</a></p>` : ""}</div>`,
    });
  } catch (e) {
    console.warn("[connect] notice email failed:", e instanceof Error ? e.message : e);
  }
}
