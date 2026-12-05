import { Suspense } from "react";
import { StaffLink } from "@/components/hr/staff-link";

export const metadata = { title: "Attendance", robots: { index: false, follow: false } };

/** A staff member's private punch-in link (no login). */
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}
async function Inner({ params }: { params: Promise<{ token: string }> }) {
  return <StaffLink token={(await params).token} />;
}
