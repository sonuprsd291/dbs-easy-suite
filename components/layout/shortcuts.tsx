"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const GO: Record<string, [string, string]> = { t: ["/crm/today", "Today"], d: ["/crm/dashboard", "Dashboard"], p: ["/crm/pipeline", "Pipeline"], k: ["/crm/tasks", "Tasks"], w: ["/crm/inbox", "WhatsApp"] };
const SKIP = ["/login", "/form", "/setup"];

/** Keyboard shortcuts for people who live in the CRM all day. Press ? to see them. */
export function KeyboardShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (SKIP.some((p) => pathname.startsWith(p))) return;
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest("input,textarea,select,[contenteditable=true]")) return;
      if (e.key === "Escape") { setHelp(false); return; }
      if (e.key === "?") { setHelp((h) => !h); return; }
      if (e.key === "/") {
        const s = document.querySelector<HTMLInputElement>('input[type="search"], input[name="lead-search"]');
        if (s) { e.preventDefault(); s.focus(); }
        return;
      }
      if (e.key === "n") {
        if (pathname.startsWith("/crm/pipeline")) window.dispatchEvent(new Event("crm:add-lead"));
        else router.push("/crm/pipeline?add=1");
        return;
      }
      if (e.key === "g") { g = Date.now(); return; }
      if (g && Date.now() - g < 1200 && GO[e.key]) { g = 0; router.push(GO[e.key][0]); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, router]);

  if (!help) return null;
  const rows: [string, string][] = [["/", "Search leads"], ["n", "Add a lead"], ...Object.entries(GO).map(([k, v]) => [`g then ${k}`, `Go to ${v[1]}`] as [string, string]), ["?", "Show / hide this help"]];
  return (
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-black/50 p-4" onClick={() => setHelp(false)} role="dialog" aria-label="Keyboard shortcuts">
      <div className="w-full max-w-sm rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-semibold mb-3">Keyboard shortcuts</h2>
        <ul className="space-y-2 text-sm">
          {rows.map(([k, d]) => (
            <li key={k} className="flex items-center justify-between gap-3"><span className="text-muted-foreground">{d}</span><kbd className="rounded border bg-muted px-2 py-0.5 text-xs font-mono">{k}</kbd></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
