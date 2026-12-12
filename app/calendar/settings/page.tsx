import { Shell } from "@/components/calendar/shared";
import { CalendarSettings } from "@/components/calendar/settings";

export const metadata = { title: "Calendar settings" };

export default function Page() {
  return <Shell><CalendarSettings /></Shell>;
}
