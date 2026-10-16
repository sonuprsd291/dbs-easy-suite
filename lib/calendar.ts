import crypto from "node:crypto";
import db from "@/lib/db";

const key = (userId: string) => `calendar.token.${userId}`;

export function getCalendarToken(userId: string, rotate = false): string {
  let t = db.settings.get(key(userId));
  if (!t || rotate) {
    t = crypto.randomBytes(24).toString("hex");
    db.settings.set(key(userId), t);
  }
  return t;
}

/** Finds the active person a feed link belongs to (constant-time compare). */
export function userForCalendarToken(token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  for (const u of db.user.findAll()) {
    if (!u.active) continue;
    const t = db.settings.get(key(u.id));
    if (t && t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token))) return u;
  }
  return null;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Folds lines longer than 75 octets as RFC 5545 requires. */
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (iso: string) => iso.slice(0, 10).replace(/-/g, "");

/** An .ics feed of the person's open tasks (their own, plus unassigned ones they created). */
export function buildFeed(userId: string, brandName: string, baseUrl: string): string {
  const tasks = db.task.list({ status: "open" }).filter((t) => t.dueAt && (t.assigneeId === userId || (!t.assigneeId && t.createdBy === userId)));
  const now = stamp(new Date());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${esc(brandName)}//Tasks//EN`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(brandName)} tasks`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const t of tasks) {
    const timed = t.dueAt!.length > 10;
    const start = timed ? new Date(t.dueAt!) : new Date(`${dateOnly(t.dueAt!).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")}T00:00:00Z`);
    if (isNaN(start.getTime())) continue;
    const end = new Date(start.getTime() + (timed ? 30 * 60000 : 86400000));
    lines.push(
      "BEGIN:VEVENT", `UID:task-${t.id}@${new URL(baseUrl).host}`, `DTSTAMP:${now}`,
      ...(timed ? [`DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`] : [`DTSTART;VALUE=DATE:${dateOnly(start.toISOString())}`, `DTEND;VALUE=DATE:${dateOnly(end.toISOString())}`]),
      `SUMMARY:${esc(t.title + (t.leadName ? ` — ${t.leadName}` : ""))}`,
      ...(t.leadId ? [`DESCRIPTION:${esc(`Open lead: ${baseUrl}/leads/${t.leadId}`)}`, `URL:${baseUrl}/leads/${t.leadId}`] : []),
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(t.title)}`, "TRIGGER;VALUE=DATE-TIME:" + stamp(timed ? start : new Date(start.getTime() + 3.5 * 3600000)), "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
