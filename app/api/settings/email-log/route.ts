import { connection, NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listEmailLog } from "@/lib/email-log";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const query = req.nextUrl.searchParams;
  const value = query.get("status");
  const status = value === "accepted" || value === "partial" || value === "failed" ? value : "";
  const rawBefore = query.get("before");
  const before = rawBefore && /^\d+$/.test(rawBefore) ? Number(rawBefore) : null;
  if (rawBefore !== null && (!before || !Number.isSafeInteger(before))) {
    return NextResponse.json({ error: "Invalid page." }, { status: 400 });
  }
  return NextResponse.json(listEmailLog(query.get("q")?.trim().slice(0, 200) ?? "", status, before), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
