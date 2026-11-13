import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";
import PushInit from "@/components/PushInit";
import { THEME_INIT_SCRIPT } from "@/components/theme/init-script";
import { KeyboardShortcuts } from "@/components/layout/shortcuts";
import { ThemeSync } from "@/components/theme/theme-sync";
import { BrandIcon } from "@/components/theme/brand-icon";

const brandName = process.env.NEXT_PUBLIC_BRAND_NAME || "DBS Easy Business Suite";

export const metadata: Metadata = {
  title: brandName,
  description: "Manage leads and conversations",
  manifest: "/manifest.json",
  icons: { icon: "/favicon.ico" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: brandName,
  },
};

export const viewport: Viewport = {
  themeColor: process.env.NEXT_PUBLIC_BRAND_COLOR || "#6366f1",
  viewportFit: "cover",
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
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Nunito+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <PushInit />
        <ThemeSync />
        <React.Suspense fallback={null}><KeyboardShortcuts /></React.Suspense>
        <BrandIcon />
      </body>
    </html>
  );
}
