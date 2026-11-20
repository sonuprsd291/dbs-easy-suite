/** Out-of-office auto-reply for WhatsApp: a message that arrives outside working hours gets one polite reply. */
import db from "./db";
import { sendWhatsAppText } from "./whatsapp";
import { DEFAULT_MESSAGE, isOpen, nextOpening, parseHours } from "./ooo-hours";

export function oooConfig() {
  const s = db.settings.getMany(["ooo.enabled", "ooo.tz", "ooo.hours", "ooo.message", "ooo.cooldownHours", "game.tz"]);
  return {
    enabled: s["ooo.enabled"] === "1",
    tz: s["ooo.tz"] || s["game.tz"] || "Asia/Kolkata",
    hours: parseHours(s["ooo.hours"] ?? null),
    message: s["ooo.message"] || DEFAULT_MESSAGE,
    cooldownMs: Math.max(1, Number(s["ooo.cooldownHours"]) || 12) * 3600e3,
  };
}

/** Called for every new customer message. Sends at most one reply per chat per cooldown, only outside working hours. */
export async function maybeAutoReply(conv: { id: string; phone: string; leadId?: string | null }, name: string | null, leadId: string | null, now = Date.now()): Promise<boolean> {
  try {
    const c = oooConfig();
    if (!c.enabled || isOpen(now, c.tz, c.hours)) return false;
    const lastKey = `oooLast.${conv.id}`;
    const last = Number(db.settings.get(lastKey) || 0);
    if (now - last < c.cooldownMs) return false;
    db.settings.set(lastKey, String(now));
    const text = c.message
      .replace(/\{\{\s*name\s*\}\}/g, (name ?? "").split(" ")[0] || "there")
      .replace(/\{\{\s*opens\s*\}\}/g, nextOpening(now, c.tz, c.hours))
      .replace(/\s{2,}/g, " ").trim();
    await sendWhatsAppText(conv.phone, text, undefined, leadId ?? conv.leadId ?? undefined, "auto");
    return true;
  } catch (e) {
    console.warn("[ooo]", e instanceof Error ? e.message : e);
    return false;
  }
}
