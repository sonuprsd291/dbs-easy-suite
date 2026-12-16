/**
 * Website form designs shared with the WordPress plugin (DBS Easy Forms): a form built on one site can be saved
 * here and loaded on another, or edited in either place. Stored as JSON in Settings (small: a few dozen forms).
 * The CRM doesn't interpret the design; it keeps it, lists it and hands it back.
 */
import crypto from "crypto";
import db from "@/lib/db";

const KEY = "webforms.defs";
const MAX_FORMS = 100;
const MAX_BYTES = 200_000;

export type WebForm = { id: string; name: string; version: number; updatedAt: string; updatedBy: string; design: Record<string, unknown> };

function all(): WebForm[] {
  try { const v = JSON.parse(db.settings.get(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function save(list: WebForm[]) { db.settings.set(KEY, JSON.stringify(list)); }

export const listWebForms = () => all().map(({ id, name, version, updatedAt, updatedBy }) => ({ id, name, version, updatedAt, updatedBy }));
export const getWebForm = (id: string) => all().find((f) => f.id === id) ?? null;

/** Save a design (new or update). `version` must match the stored one to avoid overwriting someone else's edit. */
export function putWebForm(input: { id?: string; name?: unknown; design?: unknown; version?: unknown; from?: unknown }): { ok: true; form: WebForm } | { ok: false; status: number; error: string } {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 120) : "";
  if (!name) return { ok: false, status: 400, error: "The form needs a name" };
  if (!input.design || typeof input.design !== "object" || Array.isArray(input.design)) return { ok: false, status: 400, error: "Send the form design as an object" };
  const list = all();
  const id = typeof input.id === "string" && /^[a-z0-9_-]{6,40}$/i.test(input.id) ? input.id : `wf_${crypto.randomBytes(8).toString("hex")}`;
  const cur = list.find((f) => f.id === id);
  if (cur && typeof input.version === "number" && input.version !== cur.version) {
    return { ok: false, status: 409, error: `“${cur.name}” was changed elsewhere (by ${cur.updatedBy || "someone"}). Load it again, then save.` };
  }
  if (!cur && list.length >= MAX_FORMS) return { ok: false, status: 400, error: `Up to ${MAX_FORMS} forms can be saved` };
  const form: WebForm = { id, name, version: (cur?.version ?? 0) + 1, updatedAt: new Date().toISOString(), updatedBy: typeof input.from === "string" ? input.from.slice(0, 120) : "", design: input.design as Record<string, unknown> };
  const next = cur ? list.map((f) => (f.id === id ? form : f)) : [...list, form];
  if (JSON.stringify(next).length > MAX_BYTES) return { ok: false, status: 413, error: "That form is too large to save" };
  save(next);
  return { ok: true, form };
}

export function deleteWebForm(id: string) {
  const list = all();
  const next = list.filter((f) => f.id !== id);
  if (next.length !== list.length) save(next);
  return next.length !== list.length;
}
