/** DBS Easy Accounts: guards and shared bits for the API routes. */
import { enabledModules } from "@/lib/licence";
import { NextRequest, NextResponse } from "next/server";
import db, { type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { syncSales } from "@/lib/accounts-db";

export type AccountsRole = "accountant" | "staff" | "viewer";

/** Admins count as Accountant; anyone else without a role is Staff (adds their own expenses only). */
export function accountsRole(user: Pick<PublicUser, "role" | "appRoles">): AccountsRole {
  return user.role === "admin" ? "accountant" : user.appRoles?.accounts ?? "staff";
}

/**
 * Signed in, Accounts switched on and given to this person.
 * `need`: "staff" = any Accounts user; "read" = accountant or viewer; "write" = accountant only.
 * Also brings sales from Invoicing up to date before the route reads the books.
 */
export function requireAccounts(req: NextRequest, need: "staff" | "read" | "write"): { user: PublicUser; role: AccountsRole } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("accounts")) return { error: NextResponse.json({ error: "Accounts is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "accounts")) return { error: NextResponse.json({ error: "You don't have access to Accounts" }, { status: 403 }) };
  const role = accountsRole(auth.user);
  if (need === "read" && role === "staff") return { error: NextResponse.json({ error: "Ask an accountant: you can add your own expenses only" }, { status: 403 }) };
  if (need === "write" && role !== "accountant") return { error: NextResponse.json({ error: role === "viewer" ? "You have view-only access to Accounts" : "Only an accountant can do that" }, { status: 403 }) };
  try { syncSales(); } catch (e) { console.warn("[accounts] sync", e); }
  return { user: auth.user, role };
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** A message safe to show: our own validation errors, not database or runtime internals (those are logged). */
export function safeMessage(e: unknown, fallback = "Couldn't save. Try again."): string {
  const internal = !(e instanceof Error) || e.name !== "Error" || (e as { code?: string }).code?.startsWith("SQLITE") || /SQLITE|constraint|no such (table|column)/i.test(e.message);
  if (internal) { console.error("[accounts]", e); return fallback; }
  return e.message;
}

/** Turn a thrown posting error (unbalanced, etc.) into a 400. */
export function tryPost<T>(fn: () => T): T | NextResponse {
  try { return fn(); } catch (e) { return bad(safeMessage(e)); }
}

/** Refuse an upload by its declared size before reading the body into memory. */
export function tooBig(req: NextRequest, max: number, msg: string): NextResponse | null {
  const n = Number(req.headers.get("content-length") ?? 0);
  return n > max ? bad(msg, 413) : null;
}

export const dateParam = (v: string | null, fallback: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback);
