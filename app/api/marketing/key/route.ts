import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createMarketingKey, marketingKeyInfo, revokeMarketingKey } from "@/lib/marketing-feed";

/** Admin: the Marketing Hub key (read-only lead feed). The key itself is returned only when created. */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(marketingKeyInfo());
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const key = createMarketingKey();
  audit(auth.user.id, "marketing_key.create", "Marketing Hub key created");
  return NextResponse.json({ key, ...marketingKeyInfo() });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  revokeMarketingKey();
  audit(auth.user.id, "marketing_key.revoke", "Marketing Hub key removed");
  return NextResponse.json(marketingKeyInfo());
}
