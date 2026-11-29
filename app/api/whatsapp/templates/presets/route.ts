import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createWaTemplate, listWaTemplates } from "@/lib/wa-templates";
import { WA_TEMPLATE_PRESETS } from "@/lib/wa-template-presets";

/**
 * Admin: submit ready-made templates to Meta in one go ({ names: [...] }), exactly as written, so automations can
 * use them as soon as they're approved. Ones already in the account (any status) are left alone.
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { names?: unknown };
  const names = Array.isArray(b.names) ? b.names.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
  const picks = WA_TEMPLATE_PRESETS.filter((p) => names.includes(p.name));
  if (!picks.length) return NextResponse.json({ error: "Choose the templates to set up" }, { status: 400 });
  let have;
  try { have = await listWaTemplates(); } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not reach WhatsApp" }, { status: (e as { status?: number }).status ?? 502 });
  }
  const results: { name: string; status: string; error?: string }[] = [];
  for (const p of picks) {
    const existing = have.find((t) => t.name === p.name && t.language === "en");
    if (existing) { results.push({ name: p.name, status: existing.status }); continue; }
    try {
      const r = await createWaTemplate({ name: p.name, language: "en", category: p.category, body: p.body, examples: p.variables.map((v) => v.example) });
      results.push({ name: p.name, status: r.status ?? "PENDING" });
    } catch (e) {
      results.push({ name: p.name, status: "FAILED", error: e instanceof Error ? e.message : "Meta refused it" });
    }
  }
  audit(auth.user.id, "whatsapp.templates.presets", results.map((r) => `${r.name}:${r.status}`).join(", "));
  return NextResponse.json({ results });
}
