"use client";

/** Last resort when the app shell itself fails: replaces the root layout, so it brings its own html and body. */
import "./globals.css";
import { StatusScreen } from "@/components/system/status-screen";
import { THEME_INIT_SCRIPT } from "@/components/theme/init-script";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /><title>Something went wrong</title></head>
      <body className="min-h-full flex flex-col">
        <StatusScreen kind="error" title="The app couldn't start" onRetry={() => { reset(); window.location.reload(); }} code={error?.digest}
          text="Something went wrong while loading. Reload to try again. If it keeps happening, send the reference below to your admin." />
      </body>
    </html>
  );
}
