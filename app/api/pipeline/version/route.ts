import { isBranchManager, seesAllLeads } from "@/lib/access";
import { branchSettings, userBranchIds } from "@/lib/branches";
import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import db from "@/lib/db";

/** A tiny fingerprint of the leads this person can see. Pages poll it and reload only when it changes. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const admin = seesAllLeads(auth.user);
  // Branch managers also see their branches' leads
  const mgr = isBranchManager(auth.user);
  const branches = mgr || branchSettings().owner === "branch" ? userBranchIds(auth.user.id) : [];
  const where = admin ? "" : `WHERE assignedTo = ?${branches.length ? ` OR (branchId IN (${branches.map(() => "?").join(",")})${mgr ? "" : " AND assignedTo IS NULL"})` : ""}`;
  const [l] = db.query<{ n: number; t: string | null; s: number }>(
    `SELECT COUNT(*) AS n, MAX(updatedAt) AS t, COALESCE(SUM(LENGTH(stageId)), 0) AS s FROM Lead ${where}`,
    ...(admin ? [] : [auth.user.id, ...branches]));
  const [st] = db.query<{ n: number; m: string | null }>("SELECT COUNT(*) AS n, MAX(position) AS m FROM Stage");
  return NextResponse.json({ v: `${l?.n}|${l?.t}|${l?.s}|${st?.n}|${st?.m}` });
}
