"use client";

import { InstallableApps } from "@/components/layout/installable-apps";
import Link from "next/link";
import { BookOpenCheck, Boxes, CalendarDays, FileText, FolderKanban, Kanban, Mail, Megaphone, MessageCircle, MessagesSquare, UsersRound, type LucideIcon } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { APPS, appsForUser, type AppId } from "@/lib/apps";
import { useCurrentUser } from "@/components/auth/use-current-user";

const ICON: Record<AppId, LucideIcon> = { crm: Kanban, invoice: FileText, projects: FolderKanban, accounts: BookOpenCheck, inventory: Boxes, hr: UsersRound, email: Mail, calendar: CalendarDays, paid: Megaphone, whatsapp: MessageCircle };

export function AppLauncher() {
  const { modules, licensed, loaded, brandName, brandColor } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  const ready = loaded && !loading;
  const apps = ready ? appsForUser(modules, user) : [];
  const needsLicence = ready && licensed?.length === 0;
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-6">
        <div><h1 className="text-2xl font-bold">{brandName}</h1>{apps.length > 0 && <p className="text-sm text-muted-foreground">Choose an app to open.</p>}</div>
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
          {apps.length > 0 && (
            <Link href="/team-chat" className="group rounded-xl border bg-card p-5 hover:border-foreground/30 transition-colors flex gap-4">
              <span className="w-11 h-11 rounded-xl grid place-items-center shrink-0 text-white" style={{ backgroundColor: brandColor }}><MessagesSquare className="w-5 h-5" /></span>
              <span className="min-w-0"><span className="block font-semibold">Team Chat</span><span className="block text-sm text-muted-foreground">Talk to teammates and share work.</span></span>
            </Link>
          )}
        </div>
        {ready && !needsLicence && <InstallableApps />}
        {needsLicence ? (
          <p className="text-sm text-muted-foreground">
            Add a licence key to unlock your apps. {user?.role === "admin" ? <Link href="/settings#licence" className="underline">Open licence settings</Link> : "Ask your workspace admin to activate the licence."}
          </p>
        ) : ready && apps.length === 0 && user?.role !== "admin" && (
          <p className="text-sm text-muted-foreground">Ask your workspace admin to give you access to an app.</p>
        )}
        {ready && !needsLicence && user?.role === "admin" && APPS.length > apps.length && <p className="text-xs text-muted-foreground">Turn apps off in Settings → Overview → Products.</p>}
      </div>
    </div>
  );
}
