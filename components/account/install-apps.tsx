"use client";

import { useSyncExternalStore } from "react";
import { Smartphone } from "lucide-react";
import { AccountCard } from "@/components/account/card";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { APP_ICON_V, appsForUser } from "@/lib/apps";
import { installHref, isStandalone, useInstalledApps } from "@/components/system/pwa-app";

/** Install each app you use as its own app on this phone or computer, or the whole suite as one */
export function InstallApps() {
  const { modules } = usePublicConfig();
  const { user } = useCurrentUser();
  const apps = appsForUser(modules, user);
  const installed = useInstalledApps();
  const standalone = useSyncExternalStore(() => () => {}, isStandalone, () => false);
  return (
    <AccountCard id="install" icon={Smartphone} title="Install apps" description="Put any app on your home screen or desktop with its own icon. It opens straight into that app, with the same login and data.">
      {standalone && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">You&apos;re in an installed app. Open this page in your browser (Chrome or Safari) to install others.</p>}
      <ul className="divide-y rounded-xl border">
        {apps.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-3 py-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/pwa/${a.id}-192.png?v=${APP_ICON_V}`} alt="" className="size-10 shrink-0 rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{a.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{a.tagline}</span>
            </span>
            {installed.includes(a.id) ? <span className="shrink-0 text-xs text-muted-foreground">Installed</span>
              : <a href={installHref(a.id)} className="h-9 shrink-0 rounded-lg border px-3 text-sm font-medium leading-9 hover:bg-muted">Install</a>}
          </li>
        ))}
        {apps.length > 1 && (
          <li className="flex items-center gap-3 px-3 py-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon-192.png?v=4" alt="" className="size-10 shrink-0 rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">Home</span>
              <span className="block truncate text-xs text-muted-foreground">One icon that opens Home with all your apps</span>
            </span>
            <a href={installHref("suite")} className="h-9 shrink-0 rounded-lg border px-3 text-sm font-medium leading-9 hover:bg-muted">Install</a>
          </li>
        )}
      </ul>
    </AccountCard>
  );
}
