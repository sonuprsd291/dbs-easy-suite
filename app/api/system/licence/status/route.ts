import { NextRequest, NextResponse, connection } from "next/server";
import { isLicenceId, signLicenceStatus } from "@/lib/licence";

/** Clients check by opaque licence ID. The response contains no key or customer information. */
export async function GET(req: NextRequest) {
  await connection();
  const id = req.nextUrl.searchParams.get("id");
  if (!isLicenceId(id)) return new NextResponse(null, { status: 400 });
  const status = signLicenceStatus(id);
  if (!status) return new NextResponse(null, { status: 404 });
  return new NextResponse(status, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
