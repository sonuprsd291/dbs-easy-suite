"use client";

import { useCallback, useEffect, useState } from "react";

type Platform = "meta" | "google" | "ga4";

type LogRow = {
  id: string;
  leadId: string;
  leadName: string | null;
  event: "lead" | "qualified" | "converted";
  platform: Platform;
  status: "sent" | "failed" | "skipped";
  detail: string | null;
  createdAt: string;
};

type TestResult = Record<Platform, { status: string; detail: string }>;

const EVENT_LABEL = { lead: "Lead", qualified: "Qualified", converted: "Converted" } as const;
const PLATFORM_LABEL: Record<Platform, string> = { meta: "Meta", google: "Google Ads", ga4: "GA4" };
const STATUS_STYLE: Record<string, string> = {
  sent: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  failed: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  skipped: "bg-muted text-muted-foreground",
};

export function ConversionTools() {
  const [rows, setRows] = useState<LogRow[]>([]);
  const [testing, setTesting] = useState<string | null>(null);
  const [result, setResult] = useState<{ event: string; r: TestResult } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/conversions/log");
    if (res.ok) setRows(await res.json());
  }, []);

  useEffect(() => { load(); }, [load]);

  async function test(event: keyof typeof EVENT_LABEL) {
    setTesting(event);
    setResult(null);
    try {
      const res = await fetch("/api/conversions/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event }),
      });
      setResult({ event, r: await res.json() });
    } finally {
      setTesting(null);
    }
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div>
        <h2 className="text-base font-semibold">Conversion tracking</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Moving a lead to <b>Qualified</b>, <b>Proposal</b> or <b>Won</b> sends a Qualified event. Moving it to <b>Won</b> also
          sends Converted with the deal value. Each event goes out once per lead.
        </p>
      </div>

      <div className="space-y-2">
        <div className="text-sm font-medium">Test your setup</div>
        <p className="text-xs text-muted-foreground">
          Uses a fake lead. Meta only receives it as a Test Event; Google Ads and GA4 validate it without recording anything. Save the sections above first.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(EVENT_LABEL) as (keyof typeof EVENT_LABEL)[]).map((e) => (
            <button
              key={e}
              onClick={() => test(e)}
              disabled={!!testing}
              className="px-3 py-1.5 rounded-lg border text-sm hover:bg-accent disabled:opacity-60"
            >
              {testing === e ? "Testing…" : `Test ${EVENT_LABEL[e]}`}
            </button>
          ))}
        </div>
        {result && (
          <div className="rounded-lg border divide-y text-sm">
            {(["meta", "google", "ga4"] as const).map((p) => (
              <div key={p} className="flex items-start gap-3 px-3 py-2">
                <span className="w-20 shrink-0 font-medium">{PLATFORM_LABEL[p]}</span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${STATUS_STYLE[result.r[p]?.status] ?? ""}`}>
                  {result.r[p]?.status}
                </span>
                <span className="text-muted-foreground min-w-0 break-words">{result.r[p]?.detail}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">Recent events</div>
          <button onClick={load} className="text-xs text-indigo-600 hover:underline">Refresh</button>
        </div>
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground border-b">
              <tr>
                <th className="px-3 py-2 font-medium">Lead</th>
                <th className="px-3 py-2 font-medium">Event</th>
                <th className="px-3 py-2 font-medium">Platform</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">No events yet</td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{r.leadName ?? "(deleted)"}</td>
                  <td className="px-3 py-2">{EVENT_LABEL[r.event]}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{PLATFORM_LABEL[r.platform]}</td>
                  <td className="px-3 py-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground min-w-56">{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
