import { Shell } from "@/components/hr/shared";
import { HrAttendance } from "@/components/hr/attendance";

export const metadata = { title: "Attendance" };

export default function Page() {
  return <Shell><HrAttendance /></Shell>;
}
