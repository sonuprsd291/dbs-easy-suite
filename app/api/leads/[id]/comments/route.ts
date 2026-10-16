import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json(db.leadNote.list(id));
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  const { body } = await req.json().catch(() => ({}));
  const text = typeof body === "string" ? body.trim().slice(0, 5000) : "";
  if (!text) return NextResponse.json({ error: "Write a comment first" }, { status: 400 });
  return NextResponse.json(db.leadNote.add(id, auth.user.id, text), { status: 201 });
}
