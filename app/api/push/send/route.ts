import { NextRequest, NextResponse } from "next/server";
import { sendPushToAll } from "@/lib/push";
import { requireAdmin } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await req.json();
    await sendPushToAll({
      title: body.title || "New Lead",
      body: body.body || "A new lead has been submitted.",
      url: body.url || "/",
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[push/send]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
