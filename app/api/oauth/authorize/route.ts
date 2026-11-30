import { NextRequest, NextResponse } from "next/server";
import { aiWritesAllowed, createCode, getClient } from "@/lib/api-tokens";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { featureOn } from "@/lib/features";

/** Checks an authorize request; returns the app's name for the consent screen */
function check(q: URLSearchParams) {
  if (!featureOn("aiAccess")) return { error: "AI assistant access is switched off for this workspace. An admin can turn it on in Core settings → Workspace." };
  const client = getClient(q.get("client_id") ?? "");
  if (!client) return { error: "This app isn't registered. Try connecting again from the app." };
  const redirect = q.get("redirect_uri") ?? (client.uris.length === 1 ? client.uris[0] : "");
  if (!client.uris.includes(redirect)) return { error: "The app's return address doesn't match what it registered." };
  if (q.get("response_type") !== "code") return { error: "Unsupported request (response_type must be code)." };
  const challenge = q.get("code_challenge") ?? "";
  if (!challenge || (q.get("code_challenge_method") ?? "S256") !== "S256") return { error: "The app must use PKCE (S256)." };
  return { client, redirect, challenge, state: q.get("state") };
}

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const c = check(req.nextUrl.searchParams);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  return NextResponse.json({ app: c.client.name, redirectHost: new URL(c.redirect).host, user: { name: auth.user.name, email: auth.user.email }, writesAllowed: aiWritesAllowed(), wantsWrite: /\bmcp:write\b/.test(req.nextUrl.searchParams.get("scope") ?? "") });
}

/** { query: "<the original authorize query string>", approve: boolean, write?: boolean } → where to send the browser */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { query?: string; approve?: boolean; write?: boolean };
  const q = new URLSearchParams(typeof b.query === "string" ? b.query : "");
  const c = check(q);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  const back = new URL(c.redirect);
  if (c.state) back.searchParams.set("state", c.state);
  if (!b.approve) {
    back.searchParams.set("error", "access_denied");
    return NextResponse.json({ redirect: back.toString() });
  }
  const scope = b.write === true && aiWritesAllowed() ? "write" : "read";
  back.searchParams.set("code", createCode(c.client.id, auth.user.id, c.redirect, c.challenge, scope));
  audit(auth.user.id, "ai.connect", `${c.client.name} (${scope === "write" ? "read and write" : "read only"})`);
  return NextResponse.json({ redirect: back.toString() });
}
