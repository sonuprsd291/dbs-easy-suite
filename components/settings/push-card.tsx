"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, Loader2, Smartphone } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { enablePush, getPushState, needsInstall, type PushState } from "@/lib/push-client";

/** Phone / computer alerts: shows whether this device is set up and lets you send a test. */
export function PushCard() {
  const { vapidPublicKey } = usePublicConfig();
  const [state, setState] = useState<PushState | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "enable" | "test">("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    const s = await getPushState();
    setState(s.state);
    const r = await fetch(`/api/push/status${s.endpoint ? `?endpoint=${encodeURIComponent(s.endpoint)}` : ""}`, { cache: "no-store" }).catch(() => null);
    if (r?.ok) setDevices((await r.json()).devices);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  async function enable() {
    setBusy("enable"); setNote(null);
    const r = await enablePush(vapidPublicKey ?? "");
    setBusy("");
    setNote(r.ok ? { ok: true, text: "This device is set up." } : { ok: false, text: r.error });
    refresh();
  }

  async function test() {
    setBusy("test"); setNote(null);
    // repair first: a device that allowed notifications but lost its subscription would otherwise get nothing
    if (state !== "on") await enablePush(vapidPublicKey ?? "", false);
    const r = await fetch("/api/push/test", { method: "POST" }).catch(() => null);
    const d = r?.ok ? await r.json() : null;
    setBusy("");
    if (!d) setNote({ ok: false, text: "Could not reach the server." });
    else if (d.devices === 0) setNote({ ok: false, text: "No device is set up yet. Turn on notifications on this device first." });
    else if (d.sent === 0) setNote({ ok: false, text: `The push service refused it (${d.results[0]?.status ?? "error"}). Turn notifications off and on again, then retry.` });
    else setNote({ ok: true, text: `Sent to ${d.sent} of ${d.devices} device${d.devices === 1 ? "" : "s"}. It should appear in a few seconds.` });
    refresh();
  }

  const on = state === "on";
  return (
    <div className="rounded-xl border bg-card p-6 space-y-4 mb-6">
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${on ? "bg-green-100 dark:bg-green-950 text-green-600 dark:text-green-400" : "bg-muted text-muted-foreground"}`}>
          <BellRing className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Phone &amp; desktop alerts</h2>
          <p className="text-xs text-muted-foreground">New leads, WhatsApp messages, assignments and due tasks, even when the CRM is closed.</p>
        </div>
      </div>

      {state === null ? <div className="skeleton h-10 rounded-lg" /> : (
        <>
          <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-sm flex items-center gap-2">
            {on ? <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" /> : <Smartphone className="w-4 h-4 text-muted-foreground shrink-0" />}
            <span className="min-w-0">
              {state === "on" && <>This device is <b>on</b>.{devices !== null && ` ${devices} device${devices === 1 ? "" : "s"} in total.`}</>}
              {state === "off" && "This device isn't set up yet."}
              {state === "denied" && "Notifications are blocked for this site in your browser settings."}
              {state === "unsupported" && (needsInstall() ? "On iPhone, add this app to your Home Screen, then open it from there to turn alerts on." : "This browser can't show notifications.")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {state !== "unsupported" && state !== "denied" && (
              <button onClick={enable} disabled={!!busy}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60 inline-flex items-center gap-1.5">
                {busy === "enable" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {on ? "Reconnect this device" : "Turn on for this device"}
              </button>
            )}
            <button onClick={test} disabled={!!busy || state === "unsupported" || state === "denied"}
              className="px-3 py-1.5 rounded-lg border text-sm hover:bg-muted disabled:opacity-50 inline-flex items-center gap-1.5">
              {busy === "test" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Send a test
            </button>
          </div>
          {note && <p role="status" className={`text-xs ${note.ok ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>{note.text}</p>}
          <p className="text-[11px] text-muted-foreground">You won&apos;t get an alert for things you did yourself. If a test arrives but real ones don&apos;t, check that the lead isn&apos;t assigned to someone else.</p>
        </>
      )}
    </div>
  );
}
