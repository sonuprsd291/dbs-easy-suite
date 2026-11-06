import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { applyFieldRulesToAll } from "@/lib/field-rules";
import { audit } from "@/lib/audit";

/** Run the saved "automatic field values" rules over every existing lead (only fills empty values). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const r = applyFieldRulesToAll();
  audit(auth.user.id, "fieldrules.apply", `${r.changed} of ${r.checked} leads updated`);
  return NextResponse.json(r);
}
