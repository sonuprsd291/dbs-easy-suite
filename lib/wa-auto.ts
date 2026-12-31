/**
 * WhatsApp auto-replies, run for every new customer message. At most one reply per message, in this order:
 *   1. STOP / START: opt the person out of (or back into) broadcasts, and confirm.
 *   2. The question flow (lib/wa-flow.ts), when it's on.
 *   3. Keyword replies: "price" → your price list. Each rule answers a chat at most once an hour.
 *   4. Welcome: the first time someone ever messages you.
 *   5. Away: outside working hours (lib/ooo.ts).
 * Every reply is free-form text, which WhatsApp allows because the customer has just written.
 */
import db from "./db";
import { getBrand } from "./config";
import { maybeAutoReply } from "./ooo";
import { handleFlow } from "./wa-flow";
import { sendWhatsAppText } from "./whatsapp";
import { onOptOut } from "./broadcast";
import { isOptedOut, setConsent } from "./wa-consent";
import { DEFAULT_OPT_IN, DEFAULT_OPT_OUT, DEFAULT_WELCOME, fillAuto, matchRule, norm, type KeywordRule } from "./wa-auto-rules";

export type { KeywordRule };

const STOP = new Set(["stop", "unsubscribe", "stop all", "opt out", "optout", "stop promotions"]);
const START = new Set(["start", "subscribe", "unstop"]);

export function autoConfig() {
  const s = db.settings.getMany(["wa.welcome.enabled", "wa.welcome.text", "wa.keywords", "wa.optout.enabled"]);
  let rules: KeywordRule[] = [];
  try { rules = (JSON.parse(s["wa.keywords"] || "[]") as KeywordRule[]).filter((r) => r && typeof r.keywords === "string" && typeof r.reply === "string"); } catch { /* none */ }
  return {
    welcome: s["wa.welcome.enabled"] === "1",
    welcomeText: s["wa.welcome.text"] || DEFAULT_WELCOME,
    rules,
    optOut: s["wa.optout.enabled"] !== "0", // on unless switched off
    business: getBrand().name || "us",
  };
}

/** True if this rule already answered this chat in the last hour (so a chatty customer doesn't get the same reply twice). */
function recentlySent(conversationId: string, body: string) {
  return !!db.query<{ x: number }>(
    "SELECT 1 AS x FROM Message WHERE conversationId = ? AND direction = 'outbound' AND sentBy = 'auto' AND body = ? AND createdAt > ? LIMIT 1",
    conversationId, body, new Date(Date.now() - 3600e3).toISOString(),
  )[0];
}

export async function runAutoReplies(conv: { id: string; waId?: string; phone: string; leadId?: string | null }, o: { text: string | null; name: string | null; leadId: string | null; firstMessage: boolean; heldBack?: boolean }): Promise<"optout" | "optin" | "flow" | "keyword" | "welcome" | "away" | null> {
  try {
    const c = autoConfig();
    const leadId = o.leadId ?? conv.leadId ?? undefined;
    const send = (body: string) => sendWhatsAppText(conv.phone, body, undefined, leadId, "auto");
    const t = norm(o.text ?? "");

    if (c.optOut && STOP.has(t)) {
      const waId = conv.waId ?? conv.phone;
      setConsent(waId, "out", { source: "reply", note: o.text?.trim() });
      onOptOut(waId);
      if (leadId) db.leadNote.add(leadId, null, "Replied STOP on WhatsApp: left out of broadcasts", "system");
      await send(DEFAULT_OPT_OUT);
      return "optout";
    }
    if (c.optOut && START.has(t) && isOptedOut(conv.waId ?? conv.phone)) {
      setConsent(conv.waId ?? conv.phone, "in", { source: "reply", note: o.text?.trim() });
      if (leadId) db.leadNote.add(leadId, null, "Replied START on WhatsApp: gets broadcasts again", "system");
      await send(DEFAULT_OPT_IN);
      return "optin";
    }
    // The question flow (PIN, email…) runs before keyword replies and takes the place of the welcome
    const welcome = c.welcome && o.firstMessage ? fillAuto(c.welcomeText, o.name, c.business) : null;
    if (await handleFlow(conv, { text: o.text, leadId: leadId ?? null, firstMessage: o.firstMessage, welcome, heldBack: o.heldBack })) return "flow";
    // WhatsApp held their message back: it doesn't open the 24-hour window, so typed replies wouldn't be delivered
    if (o.heldBack) return null;
    const rule = o.text ? matchRule(o.text, c.rules) : null;
    if (rule) {
      const body = fillAuto(rule.reply, o.name, c.business);
      if (body && !recentlySent(conv.id, body)) { await send(body); return "keyword"; }
    }
    if (c.welcome && o.firstMessage) {
      await send(fillAuto(c.welcomeText, o.name, c.business));
      return "welcome";
    }
    if (await maybeAutoReply(conv, o.name, o.leadId)) return "away";
  } catch (e) {
    console.warn("[wa-auto]", e instanceof Error ? e.message : e);
  }
  return null;
}
