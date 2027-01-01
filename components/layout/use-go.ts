"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { openInAppWindow } from "@/lib/app-window";

/** Go to a page from a button or shortcut: another app opens in its own window, anything else here. (Links do this by themselves.) */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => { if (!openInAppWindow(href)) router.push(href); }, [router]);
}
