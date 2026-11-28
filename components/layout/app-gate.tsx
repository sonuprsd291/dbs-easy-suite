"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { userHasApp } from "@/lib/apps";
import { usePathname } from "next/navigation";
import { packOfPath, packRoleHome, useApplyWords } from "@/components/packs/registry";

/**
 * Wraps an app's pages: nothing inside renders (or fetches) until we know the person may open this
 * app. Someone without it (an old link, a bookmark) goes home to their own app. The API refuses them anyway.
 */
export function AppGate(props: { module: string; children: React.ReactNode }) {
  // usePathname needs a Suspense boundary for pages that are pre-rendered
  return <Suspense fallback={<div className="app-shell bg-background" aria-busy />}><Gate {...props} /></Suspense>;
}

function Gate({ module, children }: { module: string; children: React.ReactNode }) {
  const router = useRouter();
  const { user, loading } = useCurrentUser();
  const { modules, loaded } = usePublicConfig();
  useApplyWords();
  const pathname = usePathname();
  const ready = !loading && loaded;
  // A pack's pages need the pack on; a pack-only role (Technician) stays on its pack's pages
  const pack = packOfPath(pathname);
  const roleHome = ready ? packRoleHome(modules, user as never) : null;
  const allowed = ready && !!user && modules.includes(module) && userHasApp(user, module) && (!pack || modules.includes(pack.id)) && (!roleHome || roleHome.allows(pathname));
  useEffect(() => { if (ready && !allowed) router.replace(roleHome && !roleHome.allows(pathname) ? roleHome.home : "/"); }, [ready, allowed, router, roleHome, pathname]);
  if (!allowed) return <div className="app-shell bg-background" aria-busy={!ready} />;
  return <>{children}</>;
}
