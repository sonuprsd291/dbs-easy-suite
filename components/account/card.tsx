import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** One block on My account: icon, title, a line of help, an optional status pill, then the controls */
export function AccountCard({ id, icon: Icon, title, description, status, children }: {
  id?: string; icon: LucideIcon; title: string; description?: ReactNode; status?: { on: boolean; label: string } | null; children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border bg-card">
      <header className="flex items-start gap-3 px-5 pt-5 pb-4">
        <span className="mt-0.5 w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 grid place-items-center shrink-0"><Icon className="w-[18px] h-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold leading-6 flex flex-wrap items-center gap-x-2 gap-y-1">
            {title}
            {status && (
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${status.on ? "bg-green-50 text-green-700 dark:bg-green-950/60 dark:text-green-400" : "bg-muted text-muted-foreground"}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${status.on ? "bg-green-500" : "bg-muted-foreground/50"}`} />{status.label}
              </span>
            )}
          </h2>
          {description && <p className="text-sm text-muted-foreground mt-0.5">{description}</p>}
        </div>
      </header>
      <div className="border-t px-5 py-4 space-y-4">{children}</div>
    </section>
  );
}

/** A setting row: label and help on the left, the control on the right (stacks on phones) */
export function SettingRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export const btn = "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border text-sm font-medium hover:bg-muted disabled:opacity-50 transition-colors";
export const btnPrimary = "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60 transition-colors";
export const field = "w-full h-10 px-3 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500";
