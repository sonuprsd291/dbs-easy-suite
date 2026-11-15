"use client";

import Link from "next/link";
import { BookOpenCheck, FileText, FolderKanban, Kanban, type LucideIcon } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { APPS, appsForUser, type AppId } from "@/lib/apps";
import { useCurrentUser } from "@/components/auth/use-current-user";

const ICON: Record<AppId, LucideIcon> = { crm: Kanban, invoice: FileText, projects: FolderKanban, accounts: BookOpenCheck };

export function AppLauncher() {
  const { modules, brandName, brandColor } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  const apps = loading ? [] : appsForUser(modules, user);
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-6">
        <div><h1 className="text-2xl font-bold">{brandName}</h1><p className="text-sm text-muted-foreground">Pick an app. Each one has its own dashboard.</p></div>
        <div className="grid sm:grid-cols-2 gap-4">
          {apps.map((a) => {
            const Icon = ICON[a.id];
            return (
              <Link key={a.id} href={a.home} className="group rounded-xl border bg-card p-5 hover:border-foreground/30 transition-colors flex gap-4">
                <span className="w-11 h-11 rounded-xl grid place-items-center shrink-0 text-white" style={{ backgroundColor: brandColor }}><Icon className="w-5 h-5" /></span>
                <span className="min-w-0"><span className="block font-semibold">{a.name}</span><span className="block text-sm text-muted-foreground">{a.tagline}</span></span>
              </Link>
            );
          })}
        </div>
        {!loading && apps.length === 0 && <p className="text-sm text-muted-foreground">You don&apos;t have access to any app yet. Ask an admin to give you access on the Team page.</p>}
        {user?.role === "admin" && APPS.length > apps.length && <p className="text-xs text-muted-foreground">More apps can be switched on in Settings → Modules.</p>}
      </div>
    </div>
  );
}
