"use client";

import { useEffect, useSyncExternalStore } from "react";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  /** Apps this person may open; null = all */
  apps?: string[] | null;
  appRoles?: { crm?: "manager" | "branch" | "sales" | "technician"; invoice?: "accountant" | "sales" | "viewer"; projects?: "manager" | "member"; accounts?: "accountant" | "staff" | "viewer"; inventory?: "manager" | "staff" | "viewer" | "head" | "supervisor" | "qc" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor" };
  owner?: boolean;
};

let cache: Promise<CurrentUser | null> | null = null;
/** The answer once known (undefined = not loaded yet), so screens can render straight away on later visits. */
let resolved: CurrentUser | null | undefined;

const listeners = new Set<() => void>();
const settle = (u: CurrentUser | null | undefined) => { resolved = u; listeners.forEach((l) => l()); return u ?? null; };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function load(): Promise<CurrentUser | null> {
  if (!cache) {
    cache = fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => settle(d?.user ?? null))
      .catch(() => settle(null));
  }
  return cache;
}

export function clearCurrentUser() {
  cache = null;
  settle(undefined);
}

export function useCurrentUser() {
  // While the page hydrates, render as the server did (no user yet), so a sign-in check that finishes mid-hydration can't make the markup disagree
  const user = useSyncExternalStore(subscribe, () => resolved ?? null, () => null);
  const loading = useSyncExternalStore(subscribe, () => resolved === undefined, () => true);
  useEffect(() => { load(); }, []);
  return { user, loading, isAdmin: user?.role === "admin" };
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  clearCurrentUser();
  window.location.href = "/login";
}
