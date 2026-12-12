import { Suspense } from "react";
import { Shell } from "@/components/calendar/shared";
import { CalendarHome } from "@/components/calendar/calendar-view";

export const metadata = { title: "Calendar" };

export default function Page() {
  return <Shell><Suspense fallback={<div className="page flex-1" />}><CalendarHome /></Suspense></Shell>;
}
