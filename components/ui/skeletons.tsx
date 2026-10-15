import { Skeleton } from "./skeleton";

/** Loading placeholders shaped like the real screens, so content swaps in without jumping. */

export function BoardSkeleton() {
  const cols = [3, 2, 3, 1, 2];
  return (
    <div role="status" aria-label="Loading pipeline" className="flex gap-3 h-full min-w-max">
      {cols.map((n, i) => (
        <div key={i} className="w-72 shrink-0 flex flex-col">
          <div className="flex items-center gap-2 mb-2 px-1">
            <Skeleton className="w-2.5 h-2.5 rounded-full" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-6 rounded-full" />
          </div>
          <div className="rounded-xl bg-muted/50 p-2 space-y-2 min-h-48">
            {Array.from({ length: n }).map((_, j) => (
              <div key={j} className="bg-card rounded-lg border p-3 space-y-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="w-7 h-7 rounded-full" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-4 w-14 rounded-full" />
                </div>
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading leads" className="rounded-xl border bg-card divide-y">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-3 py-3.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-24 hidden sm:block" />
          <Skeleton className="h-4 w-16 rounded-full" />
          <Skeleton className="h-4 w-20 ml-auto" />
        </div>
      ))}
    </div>
  );
}

export function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-start gap-3">
          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ConversationListSkeleton({ rows = 7 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading chats">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 border-b border-border/40">
          <Skeleton className="w-10 h-10 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="flex justify-between gap-3">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ChatSkeleton() {
  const bubbles = [["l", "w-40"], ["r", "w-52"], ["l", "w-64"], ["l", "w-28"], ["r", "w-44"], ["r", "w-36"]] as const;
  return (
    <div role="status" aria-label="Loading messages" className="flex-1 px-4 md:px-8 py-4 space-y-3 overflow-hidden">
      {bubbles.map(([side, w], i) => (
        <div key={i} className={`flex ${side === "r" ? "justify-end" : "justify-start"}`}>
          <Skeleton className={`h-10 rounded-xl ${w}`} />
        </div>
      ))}
    </div>
  );
}

export function LeadPageSkeleton() {
  return (
    <div role="status" aria-label="Loading lead" className="max-w-6xl mx-auto p-4 md:p-6">
      <Skeleton className="h-4 w-20 mb-4" />
      <div className="flex items-center gap-3 mb-6">
        <Skeleton className="w-12 h-12 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-64" />
        </div>
        <Skeleton className="h-9 w-44 ml-auto" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr] items-start">
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
        <div className="rounded-xl border bg-card p-5 space-y-4">
          <Skeleton className="h-8 w-64" />
          <RowsSkeleton rows={4} />
        </div>
      </div>
    </div>
  );
}

export function FormSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex-1 p-6 md:p-8 max-w-2xl mx-auto w-full space-y-6">
      <Skeleton className="h-7 w-40" />
      {Array.from({ length: blocks }).map((_, i) => (
        <div key={i} className="rounded-xl border bg-card p-6 space-y-4">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}
