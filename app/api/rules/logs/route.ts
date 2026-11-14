import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { rules } from "@/lib/suite-automations";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const app = req.nextUrl.searchParams.get("app");
  if (app !== "invoice" && app !== "core") return NextResponse.json({ error: "Unknown app" }, { status: 404 });
  return NextResponse.json(rules.logs(app));
}
