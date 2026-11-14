"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { appsForUser } from "@/lib/apps";

/** One app for this person: go straight in. Several: show the launcher. */
export default function Home() {
  const router = useRouter();
  const { modules, loaded } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  useEffect(() => {
    if (loading || !loaded) return;
    const apps = appsForUser(modules, user);
    router.replace(apps.length === 1 ? apps[0].home : "/apps");
  }, [loading, loaded, user, modules, router]);
  return null;
}
