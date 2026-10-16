import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createWaTemplate, listWaTemplates } from "@/lib/wa-templates";

/** Templates from your WhatsApp Business account (any signed-in user, so pickers can show approved ones). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json(await listWaTemplates());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load templates" }, { status: 502 });
  }
}

/** Admin: submit a new template to Meta for approval. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) : "";
  const body = typeof b.body === "string" ? b.body.trim().slice(0, 1024) : "";
  if (!name || !body) return NextResponse.json({ error: "Name and message are required" }, { status: 400 });
  const language = typeof b.language === "string" && /^[a-z]{2}(_[A-Z]{2})?$/.test(b.language) ? b.language : "en";
  const category = b.category === "UTILITY" ? "UTILITY" : "MARKETING";
  const examples = Array.isArray(b.examples) ? b.examples.slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 100)) : [];
  try {
    const r = await createWaTemplate({ name, language, category, body, examples });
    audit(auth.user.id, "wa.template.create", name);
    return NextResponse.json({ ...r, name }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Meta rejected the template" }, { status: 502 });
  }
}
