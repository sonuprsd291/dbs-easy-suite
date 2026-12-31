/** What an Email manager can build a segment from: the fields of apps they may open, and the choices for each. */
import db, { getDb, type PublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { parseTags } from "@/lib/tags";
import { usableFields } from "@/lib/marketing/segments";
import { STAGE_TYPES, type OptionSource } from "@/lib/marketing/fields";

export const segmentFields = (u: PublicUser) => usableFields((app) => userHasApp(u, app));

export function segmentOptions(): Record<OptionSource, { id: string; name: string }[]> {
  const d = getDb(), crm = enabledModules().includes("crm");
  const distinct = (rows: { v: string | null }[]) => {
    const seen = new Map<string, string>();
    for (const r of rows) for (const t of parseTags(r.v)) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    return [...seen.values()].sort((a, b) => a.localeCompare(b)).map((t) => ({ id: t, name: t }));
  };
  return {
    stages: crm ? (d.prepare("SELECT id, name FROM Stage ORDER BY position").all() as { id: string; name: string }[]) : [],
    stageTypes: STAGE_TYPES,
    sources: crm ? (d.prepare("SELECT DISTINCT lower(source) AS s FROM Lead WHERE source IS NOT NULL AND source <> '' AND isDemo = 0 ORDER BY 1").all() as { s: string }[]).map((r) => ({ id: r.s, name: r.s.charAt(0).toUpperCase() + r.s.slice(1).replace(/[_-]+/g, " ") })) : [],
    owners: crm ? [{ id: "none", name: "No owner" }, ...db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name }))] : [],
    tags: crm ? distinct(d.prepare("SELECT DISTINCT tags AS v FROM Lead WHERE tags IS NOT NULL AND isDemo = 0").all() as { v: string }[]) : [],
    labels: distinct(d.prepare("SELECT DISTINCT labels AS v FROM Contact WHERE labels IS NOT NULL").all() as { v: string }[]),
  };
}
