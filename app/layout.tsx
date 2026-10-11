import type { Metadata, Viewport } from "next";
import React from "react";
import { Plus_Jakarta_Sans, Nunito_Sans } from "next/font/google";
import "./globals.css";
import PushInit from "@/components/PushInit";

const jakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const nunitoSans = Nunito_Sans({
  variable: "--font-nunito",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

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
      className={`${jakartaSans.variable} ${nunitoSans.variable} h-full antialiased`}
    >
      <head>
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <PushInit vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""} />
      </body>
    </html>
  );
}
