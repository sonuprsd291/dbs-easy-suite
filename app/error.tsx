"use client";

/** A page crashed or its data didn't load. Offline gets its own message; otherwise retry with a reference to quote. */
import { useCallback, useEffect, useState, startTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusScreen, useReconnect } from "@/components/system/status-screen";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);

  useEffect(() => { console.error(error); }, [error]);

  const retry = useCallback(() => {
    setRetrying(true);
    startTransition(() => { router.refresh(); reset(); });
    setTimeout(() => setRetrying(false), 1500);
  }, [router, reset]);

  const online = useReconnect(retry);
  const chunk = /Loading chunk|ChunkLoadError|Failed to fetch dynamically imported module/i.test(error?.message ?? "");

  if (!online) {
    return <StatusScreen kind="offline" title="You're offline" onRetry={retry} retrying={retrying}
      text="Check your Wi-Fi or mobile data. This page will reload by itself as soon as you're back online." />;
  }
  if (chunk) {
    // A new version was deployed while this tab was open
    return <StatusScreen kind="error" title="A new version is ready" onRetry={() => window.location.reload()}
      text="The app was updated while this tab was open. Reload to get the latest version; nothing you saved is lost." />;
  }
  return <StatusScreen kind="error" title="This page didn't load" onRetry={retry} retrying={retrying} code={error?.digest}
    text="Something went wrong on our side. Try again in a moment. If it keeps happening, send the reference below to your admin." />;
}
