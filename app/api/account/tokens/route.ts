import { NextRequest, NextResponse } from "next/server";
import { aiWritesAllowed, createPersonalToken, tokensFor } from "@/lib/api-tokens";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { featureOn } from "@/lib/features";

/** My account → AI assistants: my personal tokens and connected apps */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ on: featureOn("aiAccess"), writesAllowed: aiWritesAllowed(), isAdmin: auth.user.role === "admin", tokens: tokensFor(auth.user.id) });
}

/** { name, scope: "read" | "write" } → a new personal token, shown once */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!featureOn("aiAccess")) return NextResponse.json({ error: "AI assistant access is switched off for this workspace" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { name?: unknown; scope?: unknown };
  if (tokensFor(auth.user.id).filter((t) => t.kind === "pat").length >= 20) return NextResponse.json({ error: "You have 20 tokens already. Delete one first." }, { status: 400 });
  const { token, row } = createPersonalToken(auth.user.id, typeof b.name === "string" ? b.name : "", b.scope === "write" ? "write" : "read");
  audit(auth.user.id, "ai.token.create", `${row.name} (${row.scope === "write" ? "read and write" : "read only"})`);
  return NextResponse.json({ token, id: row.id, name: row.name }, { status: 201 });
}
