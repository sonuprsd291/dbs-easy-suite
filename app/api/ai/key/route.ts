import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { settings } from "@/lib/db";
import { audit } from "@/lib/audit";

/** DELETE /api/ai/key — forget the saved AI key (Settings can't blank a secret). */
export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  settings.delete("ai.apiKey");
  audit(auth.user.id, "settings.update", "ai.apiKey removed");
  return NextResponse.json({ ok: true });
}
