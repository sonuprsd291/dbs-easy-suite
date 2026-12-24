/**
 * Verification codes for the DBS Easy Form WordPress plugin: sends a code on WhatsApp with an approved
 * AUTHENTICATION template. The plugin makes and checks the code; the CRM only delivers it. Auth: X-CRM-Key.
 * POST { phone, code, template, language } → { ok } | { error }
 */
import { NextRequest, NextResponse } from "next/server";
import { keyMatches } from "@/lib/inbound";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { acceptsIncoming } from "@/lib/licence";
import { waNumber, waPost } from "@/lib/whatsapp";

// At most 5 codes per number per hour, whatever site asks (in memory; resets on restart)
const sent = new Map<string, number[]>();
function tooMany(num: string): boolean {
  const now = Date.now(), hour = 3600_000;
  const list = (sent.get(num) ?? []).filter((t) => now - t < hour);
  if (list.length >= 5) { sent.set(num, list); return true; }
  list.push(now); sent.set(num, list);
  if (sent.size > 5000) for (const [k, v] of sent) if (!v.some((t) => now - t < hour)) sent.delete(k);
  return false;
}

export async function POST(req: NextRequest) {
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const k = `inbound|${clientIp(req)}`;
  if (isRateLimited(k, 10)) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  if (!keyMatches(req.headers.get("x-crm-key"))) { recordFailure(k); return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 }); }

  const b = await req.json().catch(() => ({})) as { phone?: unknown; code?: unknown; template?: unknown; language?: unknown };
  const code = typeof b.code === "string" && /^\d{4,8}$/.test(b.code) ? b.code : "";
  const name = typeof b.template === "string" && /^[a-z0-9_]{1,512}$/.test(b.template) ? b.template : "";
  const language = typeof b.language === "string" && /^[a-zA-Z_]{2,10}$/.test(b.language) ? b.language : "en";
  const to = typeof b.phone === "string" ? waNumber(b.phone) : "";
  if (!code || !name || to.length < 10 || to.length > 15) return NextResponse.json({ error: "Phone, code and template are required" }, { status: 400 });
  if (tooMany(to)) return NextResponse.json({ error: "Too many codes for this number. Try again later." }, { status: 429 });

  const { listWaTemplates } = await import("@/lib/wa-templates");
  const tpl = (await listWaTemplates().catch(() => [])).find((t) => t.name === name && t.language === language && t.status === "APPROVED");
  if (!tpl || tpl.category !== "AUTHENTICATION") return NextResponse.json({ error: "Choose an approved WhatsApp authentication template for codes" }, { status: 400 });

  const components: unknown[] = [{ type: "body", parameters: [{ type: "text", text: code }] }];
  // The "Copy code" / one-tap button carries the code too
  if (tpl.buttons.length) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] });
  const r = await waPost({ to, type: "template", template: { name, language: { code: language }, components } });
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 502 });
}
