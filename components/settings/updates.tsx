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
  const { st } = useUpdateStatus(isAdmin);
  const gitUpdate = !!st?.installed && st.behind > 0;
  if (!isAdmin || (!info?.updateAvailable && !gitUpdate)) return null;
  return (
    <Link href="/settings#general" className={`flex items-center gap-2 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-2 text-xs font-medium ${className}`}>
      <ArrowUpCircle className="w-4 h-4 shrink-0" /> Update available{gitUpdate ? ` · ${st!.behind} change${st!.behind === 1 ? "" : "s"}` : ` · v${info?.latest}`}
    </Link>
  );
}

type Status = { installed: boolean; state: "idle" | "updating" | "done" | "failed"; message: string; current: string; currentSubject: string; behind: number; changes: string[] };

/** Update status from the host updater (works for installs built from git). */
export function useUpdateStatus(enabled = true) {
  const [st, setSt] = useState<Status | null>(null);
  const load = async () => {
    const r = await fetch("/api/system/update", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setSt(await r.json());
    return !!r?.ok;
  };
  useEffect(() => { if (enabled) void load(); }, [enabled]);
  return { st, reload: load };
}

export function UpdateCard() {
  const info = useVersionInfo();
  const { st, reload } = useUpdateStatus();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(false);

  // While updating, poll. The app restarts for a minute, so failed requests are expected.
  useEffect(() => {
    if (!waiting && st?.state !== "updating") return;
    const t = setInterval(async () => {
      const ok = await reload();
      if (ok) setWaiting(false);
    }, 3000);
    return () => clearInterval(t);
  }, [waiting, st?.state, reload]);
  useEffect(() => { if (st?.state === "done" && waiting === false && sessionStorage.getItem("crm-updating")) { sessionStorage.removeItem("crm-updating"); window.location.reload(); } }, [st?.state, waiting]);

  async function go() {
    setBusy(true); setError("");
    const r = await fetch("/api/system/update", { method: "POST" }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false); setConfirm(false);
    if (!r?.ok) { setError(d?.error || "Could not start the update"); return; }
    try { sessionStorage.setItem("crm-updating", "1"); } catch { /* optional */ }
    setWaiting(true);
    void reload();
  }

  const updating = st?.state === "updating" || waiting;
  return (
    <div className="rounded-xl border bg-card p-6 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Version</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          {st?.installed && st.current
            ? <>You&apos;re running <span className="font-medium text-foreground">{st.current}</span>{st.currentSubject ? ` · ${st.currentSubject}` : ""}{!st.behind && st.state !== "updating" && " — up to date."}</>
            : <>You&apos;re running <span className="font-medium text-foreground">v{info?.current ?? "…"}</span>{info?.latest && !info.updateAvailable && " — the latest version."}</>}
        </p>
      </div>

      {st?.installed && updating && (
        <p role="status" className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-4 text-sm">Updating… the CRM restarts for a minute or two. This page refreshes when it&apos;s done. A backup was taken first.</p>
      )}
      {st?.installed && !updating && st.state === "failed" && <p role="alert" className="rounded-lg bg-red-500/10 text-red-600 p-4 text-sm">{st.message}</p>}
      {st?.installed && !updating && st.behind > 0 && (
        <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-4 space-y-2 text-sm">
          <p className="font-medium text-indigo-800 dark:text-indigo-200">{st.behind} new change{st.behind === 1 ? "" : "s"} available</p>
          <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">{st.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
          {!confirm ? (
            <button onClick={() => setConfirm(true)} className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700">Update now</button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Takes a backup, then restarts the CRM for 1–2 minutes. Continue?</span>
              <button onClick={go} disabled={busy} className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{busy ? "Starting…" : "Yes, update"}</button>
              <button onClick={() => setConfirm(false)} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Cancel</button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

      {!st?.installed && info?.updateAvailable && (
        <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-4 space-y-2 text-sm">
          <p className="font-medium text-indigo-800 dark:text-indigo-200">Version {info.latest} is available.</p>
          <p className="text-muted-foreground">Run this on your server. Your data is kept and the database updates itself:</p>
          <pre className="overflow-x-auto rounded-md bg-background border px-3 py-2 text-xs">cd /path/to/your/crm{"\n"}docker compose pull &amp;&amp; docker compose up -d</pre>
        </div>
      )}
      {!st?.installed && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Enable the “Update now” button</summary>
          <p className="mt-2">Run this once on your server, from the CRM folder. It checks for new versions every minute and applies them when you press the button:</p>
          <pre className="overflow-x-auto rounded-md bg-background border px-3 py-2 mt-1">sudo bash scripts/install-updater.sh</pre>
        </details>
      )}
    </div>
  );
}
