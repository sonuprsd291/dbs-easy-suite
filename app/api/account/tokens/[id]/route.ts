import { NextRequest, NextResponse } from "next/server";
import { revokeToken, setScope } from "@/lib/api-tokens";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";

/** { scope: "read" | "write" }: change what a token or connected app may do */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const b = (await req.json().catch(() => ({}))) as { scope?: unknown };
  const scope = b.scope === "write" ? "write" : "read";
  if (!setScope(auth.user.id, id, scope)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  audit(auth.user.id, "ai.token.scope", `${id} → ${scope}`);
  return NextResponse.json({ ok: true, scope });
}

/** Delete a personal token or disconnect an app */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!revokeToken(auth.user.id, id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  audit(auth.user.id, "ai.token.revoke", id);
  return NextResponse.json({ ok: true });
}
