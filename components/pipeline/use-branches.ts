"use client";

import { useEffect, useState } from "react";

export type BranchName = { id: string; name: string };

let cache: Promise<BranchName[]> | null = null;
export function clearBranchesCache() { cache = null; }

/**
 * The business's branches (id and name), fetched once and shared by the board, its filters and the list.
 * Empty when the Branches feature is off (the API returns none then), so callers can gate on `length`.
 */
export function useBranches(): BranchName[] {
  const [list, setList] = useState<BranchName[]>([]);
  useEffect(() => {
    if (!cache) cache = fetch("/api/branches").then((r) => (r.ok ? r.json() : { branches: [] }))
      .then((d: { branches?: BranchName[] }) => (d.branches ?? []).map((b) => ({ id: b.id, name: b.name }))).catch(() => []);
    let alive = true;
    cache.then((b) => alive && setList(b));
    return () => { alive = false; };
  }, []);
  return list;
}

/** Extra owners of a lead from the board's payload (the server leaves them out when the feature is off) */
export function coOwnerIds(l: { coOwners?: string | null }): string[] {
  if (!l.coOwners) return [];
  try { const a = JSON.parse(l.coOwners); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
