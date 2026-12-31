import { Shell } from "@/components/calendar/shared";
import { BookingsList } from "@/components/calendar/bookings-list";

export const metadata = { title: "Bookings" };

export default function Page() {
  return <Shell><BookingsList /></Shell>;
}
