import { cn } from "cn";

/** Pulsing placeholder block. Size and shape come from className. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-md", className)} />;
}
