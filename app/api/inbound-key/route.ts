import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getInboundKey, rotateInboundKey } from "@/lib/inbound";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ key: getInboundKey() });
}

/** Rotate: the old key stops working immediately. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ key: rotateInboundKey() });
}
