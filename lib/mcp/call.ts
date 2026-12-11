/**
 * Run one of the suite's own API handlers as a given person, inside the current request.
 * The MCP tools go through the same routes the app uses, so every permission check, validation,
 * notification and audit entry applies exactly as if that person had clicked it.
 */
import { NextRequest } from "next/server";
import type { User } from "@/lib/db";
import { SESSION_COOKIE, signSession } from "@/lib/session";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: NextRequest, ctx: { params: Promise<any> }) => Promise<Response | undefined> | Response | undefined;
export type CallResult = { ok: boolean; status: number; data: unknown };

export function caller(user: User, origin: string) {
  const cookie = `${SESSION_COOKIE}=${signSession({ uid: user.id, role: user.role, ver: user.sessionVersion })}`;
  return async function call(handler: Handler, path: string, opts: { method?: string; params?: Record<string, string>; query?: Record<string, string | number | undefined>; body?: unknown; form?: Record<string, string> } = {}): Promise<CallResult> {
    const url = new URL(path, origin);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    let body: BodyInit | undefined = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = { cookie, "sec-fetch-site": "same-origin", "x-dbs-via": "mcp" };
    if (opts.form) { const fd = new FormData(); for (const [k, v] of Object.entries(opts.form)) fd.set(k, v); body = fd; }
    else headers["content-type"] = "application/json";
    const req = new NextRequest(url, { method: opts.method ?? "GET", headers, body });
    const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
    if (!res) return { ok: false, status: 500, data: null };
    const text = await res.text();
    let data: unknown = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, data };
  };
}
export type Call = ReturnType<typeof caller>;

/** The error message a handler returned, for the assistant to read */
export const errorOf = (r: CallResult) => (r.data && typeof r.data === "object" && "error" in r.data ? String((r.data as { error: unknown }).error) : `Request failed (${r.status})`);
