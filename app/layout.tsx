import { NativeFeel } from "@/components/mobile/native-feel";
import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";
import { FloatingChatProvider } from "@/components/team-chat/floating-chat";
import PushInit from "@/components/PushInit";
import { THEME_INIT_SCRIPT } from "@/components/theme/init-script";
import { KeyboardShortcuts } from "@/components/layout/shortcuts";
import { ThemeSync } from "@/components/theme/theme-sync";
import { BrandIcon } from "@/components/theme/brand-icon";
import { ConnectionBanner } from "@/components/system/connection-banner";
import { PwaApp } from "@/components/system/pwa-app";

const brandName = process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite";

export const metadata: Metadata = {
  title: brandName,
  description: "Manage leads and conversations",
  manifest: "/manifest.json",
  icons: { icon: "/favicon.ico?v=5" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: brandName,
  },
};

export const viewport: Viewport = {
  // System bars take the app's own surface colour (kept in step with light/dark by the theme scripts)
  themeColor: "#f7f8fb",
  viewportFit: "cover",
  // An app, not a page: no pinch or double-tap zoom (text sizes are set for phones; inputs are 16px)
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <head>
        {/* Sets light/dark before first paint so there's no flash */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link rel="apple-touch-icon" href="/api/brand/icon?k=icon&s=180" />
      </head>
      <body className="min-h-full flex flex-col">
        <FloatingChatProvider>{children}</FloatingChatProvider>
        <PushInit />
        <ThemeSync />
        <React.Suspense fallback={null}><KeyboardShortcuts /></React.Suspense>
        <React.Suspense fallback={null}><BrandIcon /></React.Suspense>
        <ConnectionBanner />
        <React.Suspense fallback={null}><PwaApp /></React.Suspense>
        <NativeFeel />
      </body>
    </html>
  );
}
