"use client";

/** The page behind a staff member's private link: their own HR, nothing else, no login. */
import { useEffect, useState } from "react";
import { SelfService } from "./self";

export function StaffLink({ token }: { token: string }) {
  const [brand, setBrand] = useState("");
  useEffect(() => { void fetch("/api/public-config").then((r) => r.json()).then((c) => setBrand(c?.brand?.name ?? c?.brandName ?? "")).catch(() => {}); }, []);
  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-md px-4 pb-10" style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}>
        {brand && <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{brand}</p>}
        <SelfService base={`/api/pub-staff/${encodeURIComponent(token)}`} publicLink />
        <p className="mt-8 text-center text-xs text-muted-foreground">This link is only for you. Don&apos;t share it.</p>
      </div>
    </main>
  );
}
