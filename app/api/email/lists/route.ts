import { NextRequest, NextResponse } from "next/server";
import { lists } from "@/lib/email-db";
import { bad, requireEmail } from "@/lib/email-api";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ lists: lists.all() });
}
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { name?: string; description?: string };
  const name = (b.name ?? "").trim().slice(0, 100);
  if (!name) return bad("Give the list a name");
  return NextResponse.json({ list: lists.create(name, (b.description ?? "").trim().slice(0, 300) || null) }, { status: 201 });
}
