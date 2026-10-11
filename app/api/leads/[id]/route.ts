import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = await req.json();
  const lead = db.lead.update(id, {
    ...(body.stageId !== undefined && { stageId: body.stageId }),
    ...(body.name !== undefined && { name: body.name }),
    ...(body.company !== undefined && { company: body.company }),
    ...(body.value !== undefined && { value: body.value }),
    ...(body.phone !== undefined && { phone: body.phone }),
    ...(body.email !== undefined && { email: body.email }),
  });
  return NextResponse.json(lead);
}

// Deleting leads is admin-only
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  db.lead.delete(id);
  return NextResponse.json({ ok: true });
}
