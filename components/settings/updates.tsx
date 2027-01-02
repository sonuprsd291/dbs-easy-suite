"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpCircle, Check, CheckCircle2, Loader2 } from "lucide-react";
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
    <Link href="/settings#plan/updates" className={`flex items-center gap-2 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-2 text-xs font-medium ${className}`}>
      <ArrowUpCircle className="w-4 h-4 shrink-0" /> Update available{gitUpdate ? ` · ${st!.behind} change${st!.behind === 1 ? "" : "s"}` : ` · v${info?.latest}`}
    </Link>
  );
}

type Status = { installed: boolean; state: "idle" | "queued" | "updating" | "done" | "failed"; message: string; current: string; currentSubject: string; behind: number; changes: string[]; checkedAt?: string | null };

/** Update status from the host updater (works for installs built from git). */
export function useUpdateStatus(enabled = true) {
  const [st, setSt] = useState<Status | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/system/update", { cache: "no-store" }).catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as Status | null) : null;
    if (j) setSt(j);
    return j;
  }, []);
  useEffect(() => { if (enabled) void load(); }, [enabled, load]);
  // The server checks GitHub every minute; pick that up without a page reload
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (document.visibilityState === "visible") void load(); };
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [enabled, load]);
  return { st, reload: load };
}

/** Survives the page reload/restart: which version we started from and when. */
type Run = { from: string; at: number; offline?: boolean };
const RUN_KEY = "crm-update-run";
const readRun = (): Run | null => { try { const r = JSON.parse(localStorage.getItem(RUN_KEY) || "null"); return r && Date.now() - r.at < 30 * 60_000 ? r : null; } catch { return null; } };
const saveRun = (r: Run | null) => { try { if (r) localStorage.setItem(RUN_KEY, JSON.stringify(r)); else localStorage.removeItem(RUN_KEY); } catch { /* optional */ } };

const STEPS = ["Starting", "Backing up and building", "Restarting", "Done"];

function Progress({ step, since, slow }: { step: number; since: number; slow: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.round((now - since) / 1000));
  const hint = ["The server picks this up within a minute.", "This takes 2–5 minutes. You can keep working; the CRM stays up.", "The CRM is offline for a few seconds.", ""][step];
  return (
    <div role="status" aria-live="polite" className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-4 space-y-3 text-sm">
      <div className="flex items-center gap-2 font-medium text-indigo-800 dark:text-indigo-200">
        <Loader2 className="w-4 h-4 animate-spin" /> Updating… <span className="ml-auto tabular-nums text-xs font-normal text-muted-foreground">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>
      </div>
      <ol className="grid grid-cols-4 gap-2">
        {STEPS.map((label, i) => (
          <li key={label} className="space-y-1.5">
            <div className={`h-1.5 rounded-full ${i < step ? "bg-indigo-600" : i === step ? "bg-indigo-600/60 animate-pulse" : "bg-indigo-200 dark:bg-indigo-900"}`} />
            <span className={`flex items-center gap-1 text-xs ${i <= step ? "text-foreground" : "text-muted-foreground"}`}>{i < step && <Check className="w-3 h-3 text-indigo-600 shrink-0" />}{label}</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">{slow ? "Taking longer than usual. It's still safe to wait; if nothing changes, check updates/update.log on the server." : hint} A backup was taken first.</p>
    </div>
  );
}

const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? "just now" : m === 1 ? "a minute ago" : `${m} minutes ago`; };

export function UpdateCard() {
  const info = useVersionInfo();
  const { st, reload } = useUpdateStatus();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [finished, setFinished] = useState<string | null>(null);

  useEffect(() => { setRun(readRun()); }, []);

  // While a run is going, poll. The app restarts part-way, so failed requests are expected.
  useEffect(() => {
    if (!run && st?.state !== "updating" && st?.state !== "queued") return;
    const t = setInterval(async () => {
      const j = await reload();
      const r = readRun();
      if (!j) { if (r && !r.offline) { const n = { ...r, offline: true }; saveRun(n); setRun(n); } return; }
      if (!r) return;
      if (j.state === "failed") { saveRun(null); setRun(null); return; }
      // Finished once the server runs a different version (or reports done) and has nothing left to apply
      if ((r.from && j.current && j.current !== r.from) || j.state === "done") {
        if (j.state !== "updating" && j.state !== "queued") { saveRun(null); setRun(null); setFinished(j.current); setTimeout(() => window.location.reload(), 2500); }
      }
    }, 3000);
    return () => clearInterval(t);
  }, [run, st?.state, reload]);

  async function go() {
    setBusy(true); setError("");
    const r = await fetch("/api/system/update", { method: "POST" }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    setBusy(false); setConfirm(false);
    if (!r?.ok) { setError(d?.error || "Could not start the update"); return; }
    const n = { from: st?.current ?? "", at: Date.now() };
    saveRun(n); setRun(n);
    void reload();
  }

  const active = !finished && (!!run || st?.state === "updating" || st?.state === "queued");
  const step = run?.offline || (run?.from && st?.current && st.current !== run.from) ? 2 : st?.state === "updating" ? 1 : 0;
  const slow = !!run && Date.now() - run.at > 12 * 60_000;
  return (
    <div className="rounded-xl border bg-card p-6 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Version</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          {st?.installed && st.current
            ? <>You&apos;re running <span className="font-medium text-foreground">{st.current}</span>{st.currentSubject ? ` · ${st.currentSubject}` : ""}{!st.behind && !active && <> — up to date{st.checkedAt ? <span className="text-xs"> (checked {ago(st.checkedAt)})</span> : null}. <button type="button" onClick={() => void reload()} className="text-xs underline underline-offset-2 hover:text-foreground">Check again</button></>}</>
            : <>You&apos;re running <span className="font-medium text-foreground">v{info?.current ?? "…"}</span>{info?.latest && !info.updateAvailable && " — the latest version."}</>}
        </p>
      </div>

      {active && <Progress step={step} since={run?.at ?? Date.now()} slow={slow} />}
      {finished && (
        <p role="status" className="rounded-lg bg-green-500/10 text-green-700 dark:text-green-400 p-4 text-sm flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> Updated to <b>{finished}</b>. Refreshing…</p>
      )}
      {st?.installed && !active && !finished && st.state === "failed" && <p role="alert" className="rounded-lg bg-red-500/10 text-red-600 p-4 text-sm">{st.message}</p>}
      {st?.installed && !active && !finished && st.behind > 0 && (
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
