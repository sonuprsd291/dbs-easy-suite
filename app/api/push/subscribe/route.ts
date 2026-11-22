import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isPushEndpoint, pushKeys } from "@/lib/push-endpoint";

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const input = await req.json().catch(() => null);
    const endpoint = input?.endpoint;
    const keys = pushKeys(input?.keys);
    if (!isPushEndpoint(endpoint) || !keys) return NextResponse.json({ error: "Invalid browser push subscription" }, { status: 400 });
    const saved = db.pushSubscription.upsert({ endpoint, ...keys, userId: auth.user.id });
    if (!saved) return NextResponse.json({ error: "This subscription could not be linked to your account" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[push/subscribe]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const input = await req.json().catch(() => null);
    if (typeof input?.endpoint !== "string" || input.endpoint.length > 4096) {
      return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
    }
    db.pushSubscription.delete(input.endpoint, auth.user.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
