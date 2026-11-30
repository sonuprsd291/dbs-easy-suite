import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { commentCounts, listComments, socialConfig, socialOn } from "@/lib/social";
import { canSeeAll } from "@/lib/social-access";

/** Comments on your Instagram and Facebook posts. ?status=open|done|all &platform=instagram|facebook */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!socialOn()) return NextResponse.json({ on: false, comments: [], open: 0 });
  if (!canSeeAll(auth.user)) return NextResponse.json({ on: true, allowed: false, comments: [], open: 0 });
  const q = req.nextUrl.searchParams;
  const status = q.get("status") === "done" ? "done" : q.get("status") === "all" ? "all" : "open";
  const platform = q.get("platform") === "instagram" || q.get("platform") === "facebook" ? (q.get("platform") as "instagram" | "facebook") : undefined;
  const c = socialConfig();
  return NextResponse.json({ on: true, allowed: true, comments: listComments({ status, platform }), open: commentCounts().n, page: c.pageName, ig: c.igUsername });
}
