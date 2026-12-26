"use client";

import type { ReactNode } from "react";
import { usePublicConfig } from "./use-public-config";
import { SuiteLogo, isSuiteName } from "@/components/brand/suite-logo";

/** Centered, branded card used by the login and first-run setup pages. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { brandName, brandColor, logoUrl } = usePublicConfig();
  return (
    <main className="min-h-screen flex items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-7">
          <SuiteLogo className="h-12 w-auto" />
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          {(logoUrl || !isSuiteName(brandName)) && (
            <div className="flex items-center gap-2.5 mb-5 pb-4 border-b">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden shrink-0" style={{ backgroundColor: logoUrl ? "transparent" : brandColor }}>
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt={brandName} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-white text-sm font-bold">{brandName[0]?.toUpperCase()}</span>
                )}
              </div>
              <span className="font-semibold truncate" style={{ fontFamily: "var(--font-heading)" }}>{brandName}</span>
            </div>
          )}
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground mt-1 mb-6">{subtitle}</p>
          {children}
        </div>
      </div>
    </main>
  );
}

export function FormField({
  label, type = "text", value, onChange, autoComplete, autoFocus, hint,
}: {
  label: string; type?: string; value: string; onChange: (v: string) => void;
  autoComplete?: string; autoFocus?: boolean; hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required
        className="w-full px-3 py-2 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors disabled:opacity-60"
    >
      {busy ? "Please wait…" : children}
    </button>
  );
}
