/**
 * What every MCP tool file shares: the tool shape, input-schema helpers, the suite's own API as a caller,
 * money conversion (the suite stores paise; tools speak rupees) and teammate lookup.
 */
import type { PublicUser } from "@/lib/db";
import { errorOf, type Call, type CallResult } from "./call";
import * as teamRoute from "@/app/api/team/route";

export type Ctx = { user: PublicUser; call: Call; origin: string; apps: string[] };
export type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type Tool = {
  name: string; title: string; description: string; app: string | null; input: Schema;
  readOnly: boolean; destructive?: boolean;
  run: (ctx: Ctx, a: Record<string, unknown>) => Promise<unknown>;
};

/** A tool's failure: shown to the assistant as an error result */
export class ToolError extends Error {}
export const must = (r: CallResult) => { if (!r.ok) throw new ToolError(errorOf(r)); return r.data; };
export const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v));
export const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));
export const rupees = (paise: number) => Math.round(paise) / 100;
export const paise = (r: unknown) => Math.round(Number(r) * 100);
export const pick = <T extends Record<string, unknown>>(o: T, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== "").map((k) => [k, o[k]]));
export const limitOf = (v: unknown, def: number, max = 100) => Math.min(max, Math.max(1, num(v) ?? def));
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export const S = {
  str: (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra }),
  num: (description: string, extra: Record<string, unknown> = {}) => ({ type: "number", description, ...extra }),
  int: (description: string, extra: Record<string, unknown> = {}) => ({ type: "integer", description, ...extra }),
  bool: (description: string) => ({ type: "boolean", description }),
  date: (description: string) => ({ type: "string", description: `${description} (YYYY-MM-DD)`, pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  month: (description: string) => ({ type: "string", description: `${description} (YYYY-MM)`, pattern: "^\\d{4}-\\d{2}$" }),
  obj: (properties: Record<string, unknown>, required: string[] = []): Schema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false }),
};

/** Fields that hold paise in the suite's reports and records: rewritten to rupees when a tool returns them as-is */
const MONEY_KEYS = new Set([
  "amount", "debit", "credit", "balance", "due", "total", "paid", "payable", "receivable", "income", "expense", "expenses", "incoming", "outgoing", "cash", "opening", "closing",
  "grossProfit", "operatingProfit", "netProfit", "totalIncome", "totalExpenses", "taxable", "cgst", "sgst", "igst", "tds", "gross", "net", "deductions", "totalDeductions",
  "employerCost", "pf", "esi", "pt", "value", "costRate", "rate", "subtotal", "tax", "receivedValue", "toBill", "monthly", "gstDue", "tdsPayable", "inValue", "outValue", "adjustValue",
  "openingBalance", "monthlyCut", "recovered", "basic", "hra", "tdsMonthly", "otRate", "profit", "cashTotal", "sales", "cogs", "capWage",
]);
/** Deep-copy `v` with every money field in rupees. `buckets` maps (ageing) are money too. */
export function toRupees<T>(v: T, inBucket = false): T {
  if (Array.isArray(v)) return v.map((x) => toRupees(x, inBucket)) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) =>
      [k, typeof x === "number" && (inBucket || MONEY_KEYS.has(k)) ? rupees(x) : toRupees(x, k === "buckets")])) as T;
  }
  return v;
}

export async function team(ctx: Ctx) { return must(await ctx.call(teamRoute.GET, "/api/team")) as { id: string; name: string }[]; }
/** A teammate from "me", "unassigned"/"none", their id, their name or part of it */
export function userId(ctx: Ctx, list: { id: string; name: string }[], v: string): string | null {
  if (!v || v === "none" || v === "unassigned") return null;
  if (v === "me") return ctx.user.id;
  const t = list.find((x) => x.id === v) ?? list.find((x) => x.name.toLowerCase() === v.toLowerCase()) ?? list.filter((x) => x.name.toLowerCase().includes(v.toLowerCase())).at(0);
  if (!t) throw new ToolError(`No active teammate called "${v}"`);
  return t.id;
}

/** Find one record by id, then by an exact name (or code), then by a name that contains the text when that's unambiguous */
export function findOne<T extends { id: string }>(list: T[], v: string, what: string, names: (x: T) => (string | null | undefined)[]): T {
  const q = v.toLowerCase();
  const same = (x: T) => names(x).some((n) => n && n.toLowerCase() === q);
  const hit = list.find((x) => x.id === v) ?? list.find(same);
  if (hit) return hit;
  const partial = list.filter((x) => names(x).some((n) => n && n.toLowerCase().includes(q)));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) throw new ToolError(`"${v}" matches ${partial.length} ${what}s: ${partial.slice(0, 6).map((x) => names(x)[0]).join(", ")}. Be more specific or use the id.`);
  throw new ToolError(`No ${what} called "${v}"`);
}
