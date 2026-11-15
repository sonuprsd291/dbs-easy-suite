import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { vendors } from "@/lib/accounts-db";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ vendors: vendors.list(req.nextUrl.searchParams.get("q") ?? "") });
}

export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const v = vendors.clean(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  if (vendors.findByName(v.v.name)) return bad(`A vendor called “${v.v.name}” already exists`);
  const r = vendors.create(v.v);
  audit(auth.user.id, "accounts.vendor.create", r.name);
  return NextResponse.json(r, { status: 201 });
}
