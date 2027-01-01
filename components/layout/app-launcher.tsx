"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { AppMark } from "@/components/brand/app-mark";
import { installHref, isStandalone, useInstalledApps } from "@/components/system/pwa-app";
import { ownWindows } from "@/lib/app-window";
import type { APPS } from "@/lib/apps";

/** Home: the apps this person can open. On a computer each opens in its own window; on a phone, here. */
export function AppLauncher({ apps }: { apps: typeof APPS }) {
  const installed = useInstalledApps();
  // An installed app on a phone can't install others: that needs the browser
  const canInstall = useSyncExternalStore(() => () => {}, () => !isStandalone() || ownWindows(), () => false);
  if (!apps.length) return null;
  return (
    <section aria-labelledby="your-apps" className="rounded-2xl border bg-card p-4 md:p-5">
      <h2 id="your-apps" className="font-semibold">Your apps</h2>
      <ul className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5 lg:grid-cols-9">
        {apps.map((a) => (
          <li key={a.id} className="group relative min-w-0 text-center">
            <Link href={a.home} title={a.tagline} className="m-press flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-xs font-medium hover:bg-muted">
              <AppMark id={a.id} className="size-14 rounded-[18px]" />
              <span className="max-w-full truncate">{a.short}</span>
            </Link>
            {canInstall && !installed.includes(a.id) && (
              // Phones: More → Install apps. A full page load, so the browser offers this app and not the page before it
              <a href={installHref(a.id)} aria-label={`Install ${a.name}`} title={`Install ${a.short} as its own app`}
                className="mx-auto hidden h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground md:inline-flex hover:bg-muted hover:text-foreground">
                <Download className="w-3 h-3" aria-hidden /> Install
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
