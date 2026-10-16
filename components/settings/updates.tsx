"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpCircle } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";

type Info = { current: string; latest: string | null; updateAvailable: boolean };

let inflight: Promise<Info | null> | null = null;
function load() {
  inflight ??= fetch("/api/system/version", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Info>) : null)).catch(() => null);
  return inflight;
}

export function useVersionInfo(enabled = true) {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => { if (enabled) load().then(setInfo); }, [enabled]);
  return info;
}

/** Small sidebar notice, shown to admins only when a newer version exists. */
export function UpdateNotice({ className = "" }: { className?: string }) {
  const { isAdmin } = useCurrentUser();
  const info = useVersionInfo(isAdmin);
  if (!isAdmin || !info?.updateAvailable) return null;
  return (
    <Link href="/settings#general" className={`flex items-center gap-2 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-2 text-xs font-medium ${className}`}>
      <ArrowUpCircle className="w-4 h-4 shrink-0" /> Update available · v{info.latest}
    </Link>
  );
}

export function UpdateCard() {
  const info = useVersionInfo();
  return (
    <div className="rounded-xl border bg-card p-6 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Version</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          You&apos;re running <span className="font-medium text-foreground">v{info?.current ?? "…"}</span>
          {info?.latest && !info.updateAvailable && " — the latest version."}
        </p>
      </div>
      {info?.updateAvailable && (
        <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-4 space-y-2 text-sm">
          <p className="font-medium text-indigo-800 dark:text-indigo-200">Version {info.latest} is available.</p>
          <p className="text-muted-foreground">Run this on your server. Your data is kept and the database updates itself:</p>
          <pre className="overflow-x-auto rounded-md bg-background border px-3 py-2 text-xs">cd /path/to/your/crm{"\n"}docker compose pull &amp;&amp; docker compose up -d</pre>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Want updates without lifting a finger? Add a cron job that runs the two commands above nightly.</p>
    </div>
  );
}
