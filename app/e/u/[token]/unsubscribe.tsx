"use client";

import { useEffect, useState } from "react";

export function Unsubscribe({ token }: { token: string }) {
  const [info, setInfo] = useState<{ email: string; done: boolean; business: string } | null | false>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { void fetch(`/api/e/u/${token}?info=1`).then((r) => (r.ok ? r.json() : false)).then(setInfo).catch(() => setInfo(false)); }, [token]);
  async function go() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/e/u/${token}`, { method: "POST" }).catch(() => null);
    setBusy(false);
    if (r?.ok && info) setInfo({ ...info, done: true }); else setErr("Couldn't unsubscribe. Try again.");
  }
  if (info === null) return <p className="text-sm text-muted-foreground">One moment…</p>;
  if (!info) return <p className="font-semibold">This link isn&apos;t valid any more.</p>;
  return (
    <>
      {info.business && <p className="text-sm text-muted-foreground">{info.business}</p>}
      {info.done ? <><h1 className="mt-2 text-xl font-bold">You&apos;re unsubscribed</h1><p className="mt-2 text-sm text-muted-foreground">{info.email} won&apos;t get these emails any more.</p></> : <>
        <h1 className="mt-2 text-xl font-bold">Unsubscribe?</h1>
        <p className="mt-2 text-sm text-muted-foreground">Stop marketing emails to <span className="font-medium text-foreground">{info.email}</span>.</p>
        <button type="button" onClick={go} disabled={busy} className="mt-5 h-11 w-full rounded-xl bg-red-600 text-sm font-semibold text-white disabled:opacity-60">{busy ? "One moment…" : "Unsubscribe"}</button>
        {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
      </>}
    </>
  );
}
