import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";

import { JOB_STATUSES, MESSAGE_VALUES, listOf } from "@/lib/packs/repair/shared";
import { repairSettings } from "@/lib/packs/repair/settings";

const KEYS = { prefix: "repair.prefix", terms: "repair.terms", warrantyDays: "repair.warrantyDays", messages: "repair.messages", deliveredStage: "repair.deliveredStage", requirePayment: "repair.requirePayment" } as const;

/** Repair pack settings: job number prefix, job sheet terms, repair warranty days. Anyone in the CRM can read (for the job sheet). */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const s = repairSettings();
  return NextResponse.json(auth.user.role === "admin" ? s : { prefix: s.prefix, terms: s.terms, warrantyDays: s.warrantyDays, requirePayment: s.requirePayment, deviceTypes: s.deviceTypes, brands: s.brands, brandsOnly: s.brandsOnly, itemLabel: s.itemLabel, docs: { receipt: { template: !!s.docs.receipt.template }, invoice: { template: !!s.docs.invoice.template }, paid: { template: !!s.docs.paid.template } } });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const out: Record<string, string> = {};
  if (typeof b.prefix === "string") out[KEYS.prefix] = b.prefix.replace(/[^A-Za-z0-9-]/g, "").slice(0, 8).toUpperCase() || "JOB";
  if (typeof b.terms === "string") out[KEYS.terms] = b.terms.slice(0, 2000);
  if (b.warrantyDays !== undefined) out[KEYS.warrantyDays] = String(Math.min(3650, Math.max(0, Math.round(Number(b.warrantyDays) || 0))));
  if (b.messages && typeof b.messages === "object") {
    const m: Record<string, { template: string; lang: string; params?: string[]; text?: string }> = {};
    const ok = new Set(MESSAGE_VALUES.map((x) => x.id as string));
    for (const st of JOB_STATUSES) {
      const v = (b.messages as Record<string, { template?: unknown; lang?: unknown; params?: unknown; text?: unknown }>)[st.id];
      if (!v) continue;
      const template = typeof v.template === "string" ? v.template.slice(0, 120) : "";
      const text = typeof v.text === "string" ? v.text.trim().slice(0, 1000) : "";
      if (!template && !text) continue;
      m[st.id] = { template, lang: typeof v.lang === "string" ? v.lang.slice(0, 10) : "en", text,
        params: Array.isArray(v.params) ? v.params.map(String).filter((x) => ok.has(x)).slice(0, 10) : undefined };
    }
    out[KEYS.messages] = JSON.stringify(m);
  }
  if (b.deliveredStage !== undefined) out[KEYS.deliveredStage] = typeof b.deliveredStage === "string" && db.stage.findById(b.deliveredStage) ? b.deliveredStage : "";
  if (b.requirePayment !== undefined) out[KEYS.requirePayment] = b.requirePayment ? "1" : "0";
  if (b.deviceTypes !== undefined) { const t = listOf(b.deviceTypes); if (!t.length) return NextResponse.json({ error: "Add at least one type of item you repair" }, { status: 400 }); out["repair.types"] = t.join("\n"); }
  if (b.brands !== undefined) out["repair.brands"] = listOf(b.brands, 200).join("\n");
  if (b.brandsOnly !== undefined) out["repair.brandsOnly"] = b.brandsOnly ? "1" : "0";
  if (typeof b.itemLabel === "string") out["repair.itemLabel"] = b.itemLabel.trim().slice(0, 30) || "Device";
  const tpl = (v: unknown) => { const o = (v ?? {}) as { template?: unknown; lang?: unknown; auto?: unknown }; return { template: typeof o.template === "string" ? o.template.slice(0, 120) : "", lang: typeof o.lang === "string" ? o.lang.slice(0, 10) : "en", auto: !!o.auto }; };
  if (b.review !== undefined) out["repair.review"] = JSON.stringify(tpl(b.review));
  if (typeof b.reviewUrl === "string") out["repair.reviewUrl"] = /^https:\/\//.test(b.reviewUrl.trim()) ? b.reviewUrl.trim().slice(0, 300) : "";
  if (b.docs && typeof b.docs === "object") { const dd = b.docs as Record<string, unknown>; out["repair.docs"] = JSON.stringify({ receipt: tpl(dd.receipt), invoice: tpl(dd.invoice), paid: tpl(dd.paid) }); }
  db.settings.setMany(out);
  return NextResponse.json({ ok: true });
}
