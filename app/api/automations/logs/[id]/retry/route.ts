import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { retryAutomationWhatsApp } from "@/lib/automations";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => null);
  if (typeof body?.template !== "string" || !body.template) {
    return NextResponse.json({ error: "Select a WhatsApp template to retry" }, { status: 400 });
  }
  const { id } = await params;
  const result = await retryAutomationWhatsApp(id, body.template);
  if (!result.attempted) {
    return NextResponse.json({ error: "This run can no longer be retried. Refresh the activity list and check the chat." }, { status: 409 });
  }
  audit(auth.user.id, "automation.whatsapp.retry", id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ ok: true });
}
