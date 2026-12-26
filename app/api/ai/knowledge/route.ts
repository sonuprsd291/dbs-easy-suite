import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { cleanKnowledge, getKnowledge, saveKnowledge } from "@/lib/ai-knowledge";

/** GET: what the AI has been taught about the business. PUT { knowledge }: replace it. Admins only. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ knowledge: getKnowledge() }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => null);
  if (!body?.knowledge || typeof body.knowledge !== "object") return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  const error = saveKnowledge(cleanKnowledge(body.knowledge));
  if (error) return NextResponse.json({ error }, { status: 400 });
  audit(auth.user.id, "settings.update", "AI business knowledge");
  return NextResponse.json({ knowledge: getKnowledge() });
}
