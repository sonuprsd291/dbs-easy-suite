"use client";

/** Public demo (DEMO_MODE=1): a small pill saying the data is sample data, with a link to get the suite. */
import { usePathname } from "next/navigation";
import { usePublicConfig } from "@/components/auth/use-public-config";

export function DemoBanner() {
  const { demo } = usePublicConfig();
  const path = usePathname();
  if (!demo || path === "/login") return null;
  return (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[60] hidden md:flex items-center gap-2 rounded-full border bg-amber-50 px-3 py-1 text-xs text-amber-900 shadow-sm dark:bg-amber-950 dark:text-amber-100">
      <span className="font-semibold">Live demo</span>
      <span className="opacity-80">Sample data, resets every night</span>
      <a href={demo.cta} target="_blank" rel="noopener" className="font-semibold underline underline-offset-2">Get this for your business</a>
    </div>
  );
}
