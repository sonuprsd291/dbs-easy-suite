"use client";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle, RefreshCw, Sparkles, X } from "lucide-react";
import { CopyButton, aiBtn, aiPost, useAiOn } from "@/components/ui/ai-box";

type Facts = {
  firstReplyMinutes: number | null; avgReplyMinutes: number | null; messagesFromCustomer: number; messagesFromUs: number;
  daysSinceCustomerWrote: number | null; daysSinceWeContacted: number | null; waitingForOurReply: boolean; followUpOverdue: boolean;
};
type R = {
  summary: string; intent?: string; score?: number; temperature?: "hot" | "warm" | "cold";
  buyingSignals?: string[]; objections?: string[]; risks?: string[];
  nextStep: string; nextStepWhen?: string; message: string; facts?: Facts | null; updatedAt?: string;
};

const TEMP = {
  hot: { label: "Hot", cls: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900" },
  warm: { label: "Warm", cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900" },
  cold: { label: "Cold", cls: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900" },
};
const mins = (m: number | null | undefined) => (m == null ? "—" : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`);
const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function List({ title, items, tone }: { title: string; items?: string[]; tone: string }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className={`text-xs font-semibold mb-1 ${tone}`}>{title}</p>
      <ul className="space-y-0.5 text-sm list-disc pl-4 marker:text-muted-foreground">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

/** Lead page: the AI's read of the lead (score, intent, signals, objections, risks, next step, a message to send) and how it has been handled. */
export function LeadAi({ leadId, phone, className = "" }: { leadId: string; phone?: string; className?: string }) {
  const on = useAiOn();
  const [res, setRes] = useState<R | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [closed, setClosed] = useState(false);

  // The last saved analysis shows straight away (no AI call)
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch(`/api/ai/lead/${leadId}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.analysis) setRes(j.analysis); }).catch(() => {});
    return () => { live = false; };
  }, [leadId, on]);

  if (!on) return null;
  async function go() {
    setBusy(true); setErr(""); setClosed(false);
    try { setRes(await aiPost<R>(`/api/ai/lead/${leadId}`)); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  }

  if (!res || closed) return (
    <div className={className}>
      <button type="button" onClick={go} disabled={busy} className={aiBtn} title="Reads the lead, notes, tasks and WhatsApp chat">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? "Analysing…" : res ? "Show AI analysis" : "Analyse this lead"}
      </button>
      {err && <p className="mt-1.5 text-xs text-red-600">{err}</p>}
    </div>
  );

  const t = res.temperature ? TEMP[res.temperature] : null, f = res.facts;
  return (
    <div className={`rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900 dark:bg-indigo-950/30 ${className}`}>
      <div className="flex items-center gap-2 mb-2.5">
        <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
        <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">AI analysis</span>
        {typeof res.score === "number" && <span className="text-xs font-semibold tabular-nums rounded-full border bg-card px-2 py-0.5" title="How likely they buy soon">{res.score}/100</span>}
        {t && <span className={`text-xs font-semibold rounded-full border px-2 py-0.5 ${t.cls}`}>{t.label}</span>}
        <span className="flex-1 text-[11px] text-muted-foreground text-right">{ago(res.updatedAt)}</span>
        <button type="button" onClick={go} disabled={busy} aria-label="Analyse again" title="Analyse again" className="p-1 rounded-md text-muted-foreground hover:bg-accent">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
        <button type="button" onClick={() => setClosed(true)} aria-label="Close" className="p-1 rounded-md text-muted-foreground hover:bg-accent"><X className="w-3.5 h-3.5" /></button>
      </div>
      <div className="space-y-3 text-sm">
        <p>{res.summary}</p>
        {res.intent && <p><span className="font-medium">Wants: </span>{res.intent}</p>}
        {f && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[["First reply", mins(f.firstReplyMinutes)], ["Avg reply", mins(f.avgReplyMinutes)], ["Messages", `${f.messagesFromCustomer} in · ${f.messagesFromUs} out`], ["Last contact", f.daysSinceWeContacted == null ? "never" : `${f.daysSinceWeContacted} d ago`]].map(([k, v]) => (
              <div key={k} className="rounded-lg border bg-card px-2.5 py-1.5"><p className="text-[11px] text-muted-foreground">{k}</p><p className="font-medium tabular-nums">{v}</p></div>
            ))}
          </div>
        )}
        {f && (f.waitingForOurReply || f.followUpOverdue) && (
          <p className="text-xs font-medium text-red-700 dark:text-red-300">{[f.waitingForOurReply && "The customer is waiting for our reply.", f.followUpOverdue && "The follow-up is overdue."].filter(Boolean).join(" ")}</p>
        )}
        <div className="grid sm:grid-cols-3 gap-3">
          <List title="Buying signals" items={res.buyingSignals} tone="text-green-700 dark:text-green-400" />
          <List title="Objections" items={res.objections} tone="text-amber-700 dark:text-amber-400" />
          <List title="Risks" items={res.risks} tone="text-red-700 dark:text-red-400" />
        </div>
        {res.nextStep && <p><span className="font-medium">Next step{res.nextStepWhen ? ` (${res.nextStepWhen})` : ""}: </span>{res.nextStep}</p>}
        {res.message && (
          <div className="rounded-lg border bg-card p-2.5">
            <p className="text-xs font-medium text-muted-foreground mb-1">Follow-up message</p>
            <p className="whitespace-pre-wrap">{res.message}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyButton text={res.message} />
              {phone && <a href={`https://wa.me/${phone}?text=${encodeURIComponent(res.message)}`} target="_blank" rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-accent"><MessageCircle className="w-3.5 h-3.5 text-green-600" />Open in WhatsApp</a>}
            </div>
          </div>
        )}
      </div>
      {err && <p className="mt-1.5 text-xs text-red-600">{err}</p>}
      <p className="mt-2 text-[11px] text-muted-foreground">Written by AI from this lead&apos;s data. Check before you use it.</p>
    </div>
  );
}
