"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { userHasApp } from "@/lib/apps";

/**
 * Wraps an app's pages: nothing inside renders (or fetches) until we know the person may open this
 * app. Someone without it (an old link, a bookmark) goes home to their own app. The API refuses them anyway.
 */
export function AppGate({ module, children }: { module: string; children: React.ReactNode }) {
  const router = useRouter();
  const { user, loading } = useCurrentUser();
  const { modules, loaded } = usePublicConfig();
  const ready = !loading && loaded;
  const allowed = ready && !!user && modules.includes(module) && userHasApp(user, module);
  useEffect(() => { if (ready && !allowed) router.replace("/"); }, [ready, allowed, router]);
  if (!allowed) return <div className="app-shell bg-background" aria-busy={!ready} />;
  return <>{children}</>;
}
