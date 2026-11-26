"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { appsForUser } from "@/lib/apps";

/** One app: straight into it (its own Today/Dashboard). Several apps: the Home dashboard across them. */
export default function Home() {
  const router = useRouter();
  const { loaded, modules } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  useEffect(() => {
    if (loading || !loaded) return;
    const apps = appsForUser(modules, user);
    router.replace(apps.length === 1 ? apps[0].home : "/apps");
  }, [loading, loaded, user, modules, router]);
  return null;
}
