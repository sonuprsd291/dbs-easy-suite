import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { repairDb } from "@/lib/packs/repair/db";
import { repairRole, technicians } from "@/lib/packs/repair/access";
import { afterChange, logJobEdits, cleanJobInput, deliveryBlock, toView, visibleJob } from "@/lib/packs/repair/service";
import { audit } from "@/lib/audit";
import { getInvoice } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Job not found" }, { status: 404 });

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const job = visibleJob(auth.user, (await params).id);
  if (!job) return notFound();
  const role = repairRole(auth.user);
  return NextResponse.json({ job: toView(job, auth.user), role, technicians: role === "technician" ? [] : technicians(auth.user), customerToken: role === "technician" ? null : repairDb.customerToken(job.leadId) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const before = visibleJob(auth.user, (await params).id);
  if (!before) return notFound();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const input = cleanJobInput(body, auth.user, false);
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
  if (typeof body.invoiceId === "string" && repairRole(auth.user) !== "technician") {
    const inv = body.invoiceId ? getInvoice(body.invoiceId.slice(0, 40)) : null;
    if (body.invoiceId && (!inv || (inv.leadId && inv.leadId !== before.leadId))) return NextResponse.json({ error: "That invoice doesn't belong to this job's customer" }, { status: 400 });
    input.invoiceId = inv ? inv.id : null;
  }
  if (input.status === "delivered" && before.status !== "delivered") {
    const why = deliveryBlock({ ...before, ...input });
    if (why) return NextResponse.json({ error: why }, { status: 400 });
  }
  const after = repairDb.update(before.id, input);
  if (!after) return notFound();
  afterChange(before, after, auth.user);
  logJobEdits(before, after, auth.user.id);
  // Parts from stock leave Inventory straight away (the minute job catches anything missed)
  await import("@/lib/inventory-links").then((m) => m.runInventoryLinks()).catch(() => {});
  return NextResponse.json(toView(repairDb.get(after.id)!, auth.user));
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (repairRole(auth.user) !== "manager") return NextResponse.json({ error: "Only managers can delete a job" }, { status: 403 });
  const job = visibleJob(auth.user, (await params).id);
  if (!job) return notFound();
  repairDb.remove(job.id);
  audit(auth.user.id, "repair.delete", job.code);
  return NextResponse.json({ ok: true });
}
