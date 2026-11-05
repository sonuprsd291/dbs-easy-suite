import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { applyToExistingLeads } from "@/lib/meta-fieldmap";

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const r = applyToExistingLeads();
  audit(auth.user.id, "meta.fieldmap.apply", `${r.moved} answers on ${r.leads} leads`);
  return NextResponse.json(r);
}
