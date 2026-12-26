import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getInvoice } from "@/lib/invoice-db";
import { requireUser } from "@/lib/auth";
import { repairDb } from "@/lib/packs/repair/db";
import { canSeeJob, repairRole } from "@/lib/packs/repair/access";
import { repairSettings } from "@/lib/packs/repair/settings";
import { openStatuses as openOf } from "@/lib/packs/repair/shared";

/** Counts for the Home card and the jobs page header, limited to what this person can see. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const u = auth.user, role = repairRole(u);
  const seen = new Map<string, boolean>();
  const open = repairDb.list({ status: openOf(repairSettings().statuses), technicianId: role === "technician" ? u.id : undefined, limit: 100_000 }).filter((j) => canSeeJob(u, j, seen));
  const now = Date.now();
  const byStatus: Record<string, number> = {};
  for (const j of open) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
  // Today: booked in today, and promised for today
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const start = day.getTime(), end = start + 864e5;
  const inToday = (iso: string | null) => !!iso && Date.parse(iso) >= start && Date.parse(iso) < end;
  const all = repairDb.list({ technicianId: role === "technician" ? u.id : undefined, limit: 100_000 }).filter((j) => canSeeJob(u, j, seen));
  // Money still to collect on repair invoices (not for technicians)
  let due = 0, dueJobs = 0;
  if (role !== "technician") {
    const seen = new Set<string>();
    for (const j of all) {
      if (!j.invoiceId || seen.has(j.invoiceId) || j.status === "cancelled") continue;
      seen.add(j.invoiceId);
      const inv = getInvoice(j.invoiceId);
      if (inv && inv.status !== "cancelled" && inv.status !== "draft" && inv.total > inv.paid) { due += inv.total - inv.paid; dueJobs++; }
    }
  }
  // Who has how much on their bench
  const load = new Map<string, number>();
  for (const j of open) if (j.technicianId) load.set(j.technicianId, (load.get(j.technicianId) ?? 0) + 1);
  const techLoad = role === "technician" ? [] : [...load.entries()].map(([id, n]) => ({ name: db.user.findById(id)?.name ?? "Former member", open: n })).sort((a, b) => b.open - a.open).slice(0, 8);
  return NextResponse.json({
    role, open: open.length, byStatus,
    today: { in: all.filter((j) => inToday(j.receivedAt)).length, promised: open.filter((j) => inToday(j.promisedAt)).length },
    ready: open.filter((j) => j.status === "ready" || j.status === "paid").length,
    due: due / 100, dueInvoices: dueJobs, techLoad,
    overdue: open.filter((j) => j.status !== "ready" && j.status !== "paid" && j.promisedAt && Date.parse(j.promisedAt) < now).length,
    unassigned: open.filter((j) => !j.technicianId).length,
    // Repaired or handed back, but no invoice made yet
    unbilled: role === "technician" ? 0 : all.filter((j) => !j.invoiceId && (j.status === "ready" || j.status === "out" || j.status === "delivered")).length,
    mine: open.filter((j) => j.technicianId === u.id).length,
  });
}
