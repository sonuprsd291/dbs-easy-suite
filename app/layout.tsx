import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";
import PushInit from "@/components/PushInit";

const brandName = process.env.NEXT_PUBLIC_BRAND_NAME || "SMB CRM";

export const metadata: Metadata = {
  title: brandName,
  description: "Manage leads and conversations",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: brandName,
  },
};

export const viewport: Viewport = {
  themeColor: process.env.NEXT_PUBLIC_BRAND_COLOR || "#6366f1",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <head>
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
        <PushInit vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""} />
      </body>
    </html>
  );
}
