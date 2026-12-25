/**
 * The last few Instant Form leads Meta sent and what happened to each, shown in Settings → Meta → Lead form mapping.
 * Holds no answers from the form: only the time, Meta's lead id, the result and the error.
 * The keys are outside the prefixes the settings API reads and writes. Logging never stops a lead from coming in.
 */
import db from "./db";

export type LeadVia = "connect" | "app";
export type LeadLogEntry = { at: string; via: LeadVia; id: string; result: "created" | "duplicate" | "failed"; error?: string };
export type LeadLog = { recent: LeadLogEntry[]; refused: { at: string; via: LeadVia; reason: string }[] };

const KEY = "leadimport.recent";
const refusedKey = (via: LeadVia) => `leadimport.refused.${via}`;
const KEEP = 8;

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(db.settings.get(key) || "") as T; } catch { return fallback; }
}

/** Never store a token, even if an error message quotes one */
const clean = (s: string) => s.replace(/access_token=[^&\s]+/gi, "access_token=…").replace(/\bEAA[A-Za-z0-9]{10,}/g, "…").slice(0, 400);

export function logLead(via: LeadVia, id: string, result: LeadLogEntry["result"], error?: string) {
  try {
    const entry: LeadLogEntry = { at: new Date().toISOString(), via, id: id.slice(0, 40), result, ...(error ? { error: clean(error) } : {}) };
    db.settings.set(KEY, JSON.stringify([entry, ...read<LeadLogEntry[]>(KEY, [])].slice(0, KEEP)));
  } catch (e) { console.warn("[meta leads] log", e instanceof Error ? e.message : e); }
}

/** An event that reached the CRM but wasn't accepted. Anyone can call the webhook, so at most one write a minute. */
export function logRefused(via: LeadVia, reason: string) {
  try {
    const last = read<{ at?: string }>(refusedKey(via), {});
    if (last.at && Date.now() - Date.parse(last.at) < 60_000) return;
    db.settings.set(refusedKey(via), JSON.stringify({ at: new Date().toISOString(), via, reason }));
  } catch (e) { console.warn("[meta leads] log", e instanceof Error ? e.message : e); }
}

export function leadLog(): LeadLog {
  return {
    recent: read<LeadLogEntry[]>(KEY, []),
    refused: (["connect", "app"] as const).flatMap((v) => { const r = read<LeadLog["refused"][number] | null>(refusedKey(v), null); return r ? [r] : []; }),
  };
}
