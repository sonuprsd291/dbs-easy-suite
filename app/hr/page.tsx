import { Shell } from "@/components/hr/shared";
import { HrToday } from "@/components/hr/today";

export const metadata = { title: "Today" };

export default function Page() {
  return <Shell><HrToday /></Shell>;
}
