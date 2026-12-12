import { Suspense } from "react";
import { PublicBooking } from "@/components/calendar/public-booking";

export const metadata = { title: "Book a time", robots: { index: false, follow: false } };

/** A public booking page (no login): customers pick a free time. */
export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}
async function Inner({ params }: { params: Promise<{ slug: string }> }) {
  return <PublicBooking slug={(await params).slug} />;
}
