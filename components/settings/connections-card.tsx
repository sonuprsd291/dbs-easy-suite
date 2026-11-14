"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed } from "lucide-react";

type Key = "email" | "whatsapp" | "metaLeads" | "metaCapi" | "google";

const INFO: Record<Key, { label: string; why: string; tab: string }> = {
  email: { label: "Email (SMTP)", why: "Sends alerts, and emails documents to customers", tab: "notifications" },
  whatsapp: { label: "WhatsApp", why: "Chats with leads and sends messages to customers", tab: "whatsapp" },
  metaLeads: { label: "Meta lead forms", why: "Facebook and Instagram form leads arrive in the pipeline", tab: "meta" },
  metaCapi: { label: "Meta Conversions API", why: "Tells Meta which leads qualified and closed", tab: "meta" },
  google: { label: "Google Ads", why: "Tells Google which leads qualified and closed", tab: "google" },
};

/** What this app needs from Core settings, and whether it's ready. Keys are entered once, in Core. */
export function ConnectionsCard({ need }: { need: Key[] }) {
  const [s, setS] = useState<Record<Key, boolean> | null>(null);
  useEffect(() => { fetch("/api/connections", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setS).catch(() => setS(null)); }, []);
  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold">Connections this app uses</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Accounts and keys are set up once in Core settings and shared by every app.</p>
      </div>
      <ul className="divide-y rounded-lg border">
        {need.map((k) => {
          const ok = s?.[k];
          return (
            <li key={k} className="flex flex-wrap items-center gap-3 px-3 py-3">
              {ok ? <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" aria-hidden /> : <CircleDashed className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden />}
              <div className="mr-auto min-w-0">
                <p className="text-sm font-medium">{INFO[k].label} <span className={`ml-1 text-xs font-normal ${ok ? "text-green-600" : "text-muted-foreground"}`}>{s === null ? "…" : ok ? "Connected" : "Not set up"}</span></p>
                <p className="text-xs text-muted-foreground">{INFO[k].why}</p>
              </div>
              <Link href={`/settings#${INFO[k].tab}`} className="text-sm text-indigo-600 hover:underline whitespace-nowrap">{ok ? "Manage in Core" : "Set up in Core"}</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
