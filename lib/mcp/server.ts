/**
 * MCP server (Model Context Protocol, Streamable HTTP, stateless): lets an AI assistant such as Claude
 * use this workspace as the signed-in person. JSON-RPC over POST /api/mcp; plain JSON responses, no sessions.
 */
import { NextRequest, NextResponse } from "next/server";
import { aiWritesAllowed, userForToken } from "@/lib/api-tokens";
import { userHasApp } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { toPublicUser } from "@/lib/db";
import { featureOn } from "@/lib/features";
import { enabledModules } from "@/lib/licence";
import { MODULES } from "@/lib/modules";
import { caller } from "./call";
import { TOOLS, ToolError, type Ctx, type Tool } from "./tools";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "dbs-easy-business-suite", title: "DBS Easy Business Suite", version: "1.3.0" };

/** This workspace's public address (behind the reverse proxy) */
export function publicOrigin(req: NextRequest): string {
  const env = process.env.APP_URL?.replace(/\/+$/, "");
  if (env) return env;
  const proto = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")).split(",")[0].trim();
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host).split(",")[0].trim();
  return `${proto}://${host}`;
}

// Per token: 120 calls a minute
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string): boolean {
  const now = Date.now(), h = hits.get(key);
  if (!h || now - h.t > 60_000) { if (hits.size > 5000) hits.clear(); hits.set(key, { n: 1, t: now }); return false; }
  return ++h.n > 120;
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function unauthorized(req: NextRequest, why = "Sign in to use this workspace") {
  const meta = `${publicOrigin(req)}/.well-known/oauth-protected-resource/api/mcp`;
  return NextResponse.json({ error: "unauthorized", error_description: why }, { status: 401, headers: { "WWW-Authenticate": `Bearer resource_metadata="${meta}"` } });
}

export async function handleMcp(req: NextRequest): Promise<Response> {
  if (!featureOn("aiAccess")) return NextResponse.json({ error: "AI assistant access is switched off for this workspace" }, { status: 404 });
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const who = userForToken(bearer);
  if (!who) return unauthorized(req, bearer ? "The token is invalid or expired" : undefined);
  if (limited(who.tokenId)) return NextResponse.json(fail(null, -32000, "Too many requests, slow down"), { status: 429, headers: { "Retry-After": "30" } });

  let payload: unknown;
  try { payload = await req.json(); } catch { return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 }); }

  const user = toPublicUser(who.user);
  const origin = publicOrigin(req);
  const mods: string[] = [...enabledModules()];
  const apps: string[] = MODULES.filter((m) => mods.includes(m.id) && userHasApp(user, m.id)).map((m) => m.id);
  const ctx: Ctx = { user, call: caller(who.user, origin), origin, apps };
  // Read-only unless this connection was given write access and the workspace allows changes
  const canWrite = who.scope === "write" && aiWritesAllowed();
  const allowed = TOOLS.filter((t) => (!t.app || apps.includes(t.app)) && (canWrite || t.readOnly));

  const one = async (m: Rpc) => {
    if (!m || typeof m !== "object" || typeof m.method !== "string") return fail(m?.id, -32600, "Invalid request");
    const isNote = m.id === undefined || m.id === null;
    switch (m.method) {
      case "initialize": {
        const asked = String(m.params?.protocolVersion ?? "");
        return ok(m.id, {
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER,
          instructions: `You are working in ${user.name}'s DBS Easy Business Suite workspace (${origin}). Every tool acts as ${user.name} with their permissions. Tools are listed only for the apps this person can use (CRM with the WhatsApp inbox, Billing, Projects, Accounts, Inventory, HR, Email, and the Repair Service and Private Label Plant packs when added). Amounts are in Indian rupees. Start the day with today_briefing. Quotes, invoices and purchase orders are created as drafts; nothing is sent to customers by these tools (email and WhatsApp tools only read, assign, close and add private notes), except that changing a repair job's status can send the customer the same WhatsApp update the app sends. ${canWrite ? "Ask before changing records unless the user asked for the change." : "This connection is READ-ONLY: you can look things up but not create or change anything."}`,
        });
      }
      case "ping": return ok(m.id, {});
      case "tools/list":
        return ok(m.id, { tools: allowed.map(describe) });
      case "tools/call": {
        const name = String(m.params?.name ?? "");
        const tool = allowed.find((t) => t.name === name);
        if (!tool) {
          const exists = TOOLS.some((t) => t.name === name && !t.readOnly);
          if (exists && !canWrite) return ok(m.id, { content: [{ type: "text", text: aiWritesAllowed() ? "This connection is read-only. Give it write access on My account → AI assistants." : "Changes through AI assistants are switched off for this workspace." }], isError: true });
          return fail(m.id, -32602, `Unknown tool: ${name}`);
        }
        const args = (m.params?.arguments && typeof m.params.arguments === "object" ? m.params.arguments : {}) as Record<string, unknown>;
        try {
          const out = await tool.run(ctx, args);
          if (!tool.readOnly) audit(user.id, `ai.${tool.name}`, summary(args));
          return ok(m.id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: Array.isArray(out) ? { items: out } : out, isError: false });
        } catch (e) {
          const msg = e instanceof ToolError ? e.message : "Something went wrong running this tool";
          if (!(e instanceof ToolError)) console.warn("[mcp]", tool.name, e);
          return ok(m.id, { content: [{ type: "text", text: msg }], isError: true });
        }
      }
      default:
        if (isNote || m.method.startsWith("notifications/")) return null;
        return fail(m.id, -32601, `Method not found: ${m.method}`);
    }
  };

  if (Array.isArray(payload)) {
    const out = (await Promise.all(payload.map((m) => one(m as Rpc)))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new Response(null, { status: 202 });
  }
  const res = await one(payload as Rpc);
  return res ? NextResponse.json(res) : new Response(null, { status: 202 });
}

function describe(t: Tool) {
  return {
    name: t.name, title: t.title, description: t.description, inputSchema: t.input,
    annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: !!t.destructive, idempotentHint: t.readOnly, openWorldHint: false },
  };
}
const summary = (a: Record<string, unknown>) => JSON.stringify(a).slice(0, 300);
