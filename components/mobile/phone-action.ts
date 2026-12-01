"use client";

/**
 * The page's main action on a phone (Book in a device, New lead…). A page registers it and the floating
 * button at the bottom right does exactly that, so the most used action is always under the thumb.
 * Pages without one get the general Create sheet instead.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { LucideIcon } from "lucide-react";

export type PhoneAction = { label: string; icon?: LucideIcon; href?: string; onClick?: () => void };

let current: PhoneAction | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function usePhoneAction(action: PhoneAction | null) {
  const key = action ? `${action.label}|${action.href ?? ""}` : "";
  useEffect(() => {
    if (!action) return;
    current = action;
    emit();
    return () => { if (current === action || current?.label === action.label) { current = null; emit(); } };
    // re-register only when what the button says or where it goes changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // keep the latest click handler without re-registering
  useEffect(() => { if (action && current && current.label === action.label) current.onClick = action.onClick; });
}

export function useCurrentPhoneAction() {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => { subs.delete(f); }; },
    () => current,
    () => null,
  );
}
