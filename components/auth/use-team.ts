"use client";

import { useEffect, useState } from "react";

export type TeamMember = { id: string; name: string };

let cache: Promise<TeamMember[]> | null = null;
export function clearTeamCache() { cache = null; }

/** Active teammates (for owner pickers and filters). Fetched once and shared. */
export function useTeam(): TeamMember[] {
  const [team, setTeam] = useState<TeamMember[]>([]);
  useEffect(() => {
    if (!cache) cache = fetch("/api/team").then((r) => (r.ok ? r.json() : [])).catch(() => []);
    let alive = true;
    cache.then((t) => alive && setTeam(t));
    return () => { alive = false; };
  }, []);
  return team;
}

export function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?";
}
