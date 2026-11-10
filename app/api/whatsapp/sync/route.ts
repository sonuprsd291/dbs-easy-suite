import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { requestWaSync } from "@/lib/wa-sync";

/** Admin: ask Meta to send the WhatsApp Business app's contacts and chat history now. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const r = await requestWaSync();
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  audit(auth.user.id, "wa.history.request", r.requestId ?? "");
  return NextResponse.json({ ok: true, requestId: r.requestId ?? null });
}
