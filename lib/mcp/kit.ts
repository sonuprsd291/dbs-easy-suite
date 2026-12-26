/** Shared pieces of the MCP tools: the tool shape, input schemas, and turning API answers into clean output. */
import type { PublicUser } from "@/lib/db";
import type { FeatureId } from "@/lib/features-shared";
import { errorOf, type Call, type CallResult } from "./call";
import * as teamRoute from "@/app/api/team/route";

export type Ctx = { user: PublicUser; call: Call; origin: string; apps: string[] };
type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type Args = Record<string, unknown>;
export type Row = Record<string, unknown>;
export type Tool = {
  name: string; title: string; description: string; app: string | null; input: Schema;
  /** Only listed while this workspace feature is on */
  feature?: FeatureId;
  readOnly: boolean; destructive?: boolean;
  run: (ctx: Ctx, a: Args) => Promise<unknown>;
};

/** A tool's failure: shown to the assistant as an error result */
export class ToolError extends Error {}
export const must = (r: CallResult) => { if (!r.ok) throw new ToolError(errorOf(r)); return r.data; };
export const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v));
export const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));
export const rupees = (paise: number) => Math.round(paise) / 100;
export const pick = <T extends Row>(o: T, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== "").map((k) => [k, o[k]]));
/** Rupees from the assistant → paise for the API */
export function paise(v: unknown, what: string): number {
  const n = Number(v);
  if (v === "" || v === null || !Number.isFinite(n)) throw new ToolError(`${what} must be an amount in rupees`);
  return Math.round(n * 100);
}

export const S = {
  str: (description: string, extra: Row = {}) => ({ type: "string", description, ...extra }),
  num: (description: string, extra: Row = {}) => ({ type: "number", description, ...extra }),
  int: (description: string, extra: Row = {}) => ({ type: "integer", description, ...extra }),
  bool: (description: string) => ({ type: "boolean", description }),
  list: (items: unknown, description: string, extra: Row = {}) => ({ type: "array", items, description, ...extra }),
  obj: (properties: Row, required: string[] = []): Schema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false }),
  limit: (def: number, max: number) => ({ type: "integer", description: `Max results (default ${def}, max ${max})`, minimum: 1, maximum: max }),
};

/** First `limit` rows, with the full count so the assistant knows when there's more */
export function top<T>(list: T[], limit: unknown, def: number, max: number) {
  const n = Number(limit);
  return { total: list.length, rows: list.slice(0, Math.min(max, Math.max(1, Number.isFinite(n) && n ? Math.floor(n) : def))) };
}

const scale = (v: unknown): unknown =>
  typeof v === "number" ? rupees(v) : Array.isArray(v) ? v.map(scale) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scale(x)])) : v;
/**
 * Paise → rupees, at any depth: each named amount becomes `<name>_rupees`. A named object (e.g. `buckets`) has every
 * number in it converted. Name every amount an API returns, or it would reach the assistant 100 times too big.
 */
export function money(v: unknown, keys: string[]): unknown {
  if (Array.isArray(v)) return v.map((x) => money(x, keys));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => (keys.includes(k) && x !== null ? [`${k}_rupees`, scale(x)] : [k, money(x, keys)])));
}
/** Leaves out keys at any depth: private links, bank details, and anything the assistant has no use for */
export function omit(v: unknown, keys: string[]): unknown {
  if (Array.isArray(v)) return v.map((x) => omit(x, keys));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)).map(([k, x]) => [k, omit(x, keys)]));
}

/** One of a list by id, or by exact name */
export function byName<T extends { id: string; name: string }>(list: T[], v: string, what: string): T {
  const hit = list.find((x) => x.id === v) ?? list.find((x) => x.name.toLowerCase() === v.toLowerCase());
  if (!hit) throw new ToolError(`Unknown ${what} "${v}". Choose from: ${list.slice(0, 40).map((x) => x.name).join(", ") || "none set up yet"}`);
  return hit;
}

export async function team(ctx: Ctx) { return must(await ctx.call(teamRoute.GET, "/api/team")) as { id: string; name: string }[]; }
export function userId(ctx: Ctx, list: { id: string; name: string }[], v: string): string | null {
  if (!v || v === "none" || v === "unassigned") return null;
  if (v === "me") return ctx.user.id;
  const t = list.find((x) => x.id === v) ?? list.find((x) => x.name.toLowerCase() === v.toLowerCase()) ?? list.filter((x) => x.name.toLowerCase().includes(v.toLowerCase())).at(0);
  if (!t) throw new ToolError(`No active teammate called "${v}"`);
  return t.id;
}

/** Today in India, YYYY-MM-DD */
export const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  if (!Number.isFinite(t)) throw new ToolError(`"${d}" isn't a date: use YYYY-MM-DD`);
  return new Date(t + n * 864e5).toISOString().slice(0, 10);
};
