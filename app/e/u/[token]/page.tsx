import { Suspense } from "react";
import { Unsubscribe } from "./unsubscribe";

export const metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

/** The page an email's Unsubscribe link opens */
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="min-h-dvh bg-background grid place-items-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 text-center shadow-sm">
        <Suspense><Inner params={params} /></Suspense>
      </div>
    </main>
  );
}
async function Inner({ params }: { params: Promise<{ token: string }> }) {
  return <Unsubscribe token={(await params).token} />;
}
