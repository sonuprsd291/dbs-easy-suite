import { NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { enabledModules } from "@/lib/licence";

/** Public: field definitions (no values) so the hosted /form page can show the business's custom fields. */
export async function GET() {
  await connection();
  if (!enabledModules().includes("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const fields = db.customField.findAll().map(({ key, label, type, options }) => ({ key, label, type, options }));
  return NextResponse.json(fields, { headers: { "Access-Control-Allow-Origin": "*" } });
}
