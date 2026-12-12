import { Suspense } from "react";
import { ManageBooking } from "@/components/calendar/public-booking";

export const metadata = { title: "Your booking", robots: { index: false, follow: false } };

/** A customer's own booking, behind its private link: see it or cancel it. */
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}
async function Inner({ params }: { params: Promise<{ token: string }> }) {
  return <ManageBooking token={(await params).token} />;
}
