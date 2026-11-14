"use client";

import { useEffect, useState } from "react";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  /** Apps this person may open; null = all */
  apps?: string[] | null;
  appRoles?: { crm?: "manager" | "sales"; invoice?: "accountant" | "sales" | "viewer" };
  owner?: boolean;
};

let cache: Promise<CurrentUser | null> | null = null;

function load(): Promise<CurrentUser | null> {
  if (!cache) {
    cache = fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.user ?? null)
      .catch(() => null);
  }
  return cache;
}

export function clearCurrentUser() {
  cache = null;
}

export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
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
