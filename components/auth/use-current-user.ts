"use client";

import { useEffect, useState } from "react";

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

function load(): Promise<CurrentUser | null> {
  if (!cache) {
    cache = fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (resolved = d?.user ?? null))
      .catch(() => (resolved = null));
  }
  return cache;
}

export function clearCurrentUser() {
  cache = null;
  resolved = undefined;
}

export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(resolved ?? null);
  const [loading, setLoading] = useState(resolved === undefined);
  useEffect(() => {
    let alive = true;
    load().then((u) => {
      if (!alive) return;
      setUser(u);
      setLoading(false);
    });
    return () => { alive = false; };
  }, []);
  return { user, loading, isAdmin: user?.role === "admin" };
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  clearCurrentUser();
  window.location.href = "/login";
}
