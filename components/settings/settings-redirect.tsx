"use client";

import { useEffect } from "react";

/** An old settings address (CRM settings, Billing settings…): open the same tab in the Settings hub. */
export function SettingsRedirect({ to }: { to: string }) {
  useEffect(() => {
    const h = window.location.hash.slice(1);
    window.location.replace(`/settings#${h || to}`);
  }, [to]);
  return null;
}
