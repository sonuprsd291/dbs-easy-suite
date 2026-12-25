import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { getDb, settings } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";

const put = (k: string, v: string) => getDb().prepare("INSERT INTO Settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, v);

/** GET → whether a live data link exists. POST → a new link (shown once; replaces the old one). DELETE → switch it off. Admins only. */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ active: !!settings.get("leads.feedHash"), createdAt: settings.get("leads.feedAt") || null });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const token = randomBytes(32).toString("base64url");
  put("leads.feedHash", createHash("sha256").update(token).digest("hex"));
  put("leads.feedAt", new Date().toISOString());
  audit(auth.user.id, "leads.feed.create");
  return NextResponse.json({ url: `${req.nextUrl.origin}/api/leads/feed?token=${token}` });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  put("leads.feedHash", "");
  audit(auth.user.id, "leads.feed.revoke");
  return NextResponse.json({ ok: true });
}
