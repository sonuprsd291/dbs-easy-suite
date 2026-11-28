import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { alertLow } from "@/lib/inventory-api";
import { plantSettings, runs } from "@/lib/packs/bottling/db";
import { backdateError, bad, can, inPlant, requirePlant } from "@/lib/packs/bottling/access";
import { checkWastage } from "@/lib/packs/bottling/alerts";
import { cleanRun } from "@/lib/packs/bottling/runs-api";

type Ctx = { params: Promise<{ id: string }> };

/** { action: "edit" | "approve" | "reverse" | "discard", ...fields } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const r = runs.get((await params).id);
  if (!r || !inPlant(a.scope, r.locationId)) return bad("Entry not found", 404);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const head = can(a.role, "approve");
  const mine = r.createdBy === a.user.id && Date.now() - Date.parse(r.createdAt) < plantSettings().editHours * 3600e3;
  switch (b.action) {
    case "edit": {
      if (r.status !== "pending") return bad("Approved entries are locked. Reverse it and enter it again.");
      if (!head && !(mine && can(a.role, "run"))) return bad(`You can change your own entry for ${plantSettings().editHours} hours, until it's approved. After that, ask the Plant Head.`, 403);
      const c = cleanRun({ ...r, ...b }, r.locationId, r.id);
      if ("error" in c) return bad(c.error!);
      const back = backdateError(a.role, c.v!.date); if (back) return bad(back);
      const x = runs.update(r.id, c.v!); audit(a.user.id, "bottling.run.edit", `#${r.number}`);
      return NextResponse.json({ run: x });
    }
    case "approve": {
      if (!head) return bad("Only the Plant Head approves production", 403);
      const x = runs.approve(r.id, a.user.id);
      if ("error" in x) return bad(x.error);
      audit(a.user.id, "bottling.run.approve", `#${r.number} · ${r.batchNo}`);
      alertLow(x.low); checkWastage(r.id, plantSettings().wasteAlertPct);
      return NextResponse.json({ run: x.run });
    }
    case "reverse": {
      if (!head) return bad("Only the Plant Head reverses an approved entry", 403);
      const e = runs.reverse(r.id, a.user.id); if (e) return bad(e);
      audit(a.user.id, "bottling.run.reverse", `#${r.number}`);
      return NextResponse.json({ ok: true });
    }
    case "discard": {
      if (r.status !== "pending") return bad("Only an entry waiting for approval can be discarded");
      if (!head && !mine) return bad("Not your entry", 403);
      runs.setStatus(r.id, "discarded"); audit(a.user.id, "bottling.run.discard", `#${r.number}`);
      return NextResponse.json({ ok: true });
    }
  }
  return bad("Unknown action");
}
