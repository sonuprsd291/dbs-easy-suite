import { Shell } from "@/components/invoices/shared";
import { PaidSettings } from "@/components/paid/settings";

export const metadata = { title: "Ads settings" };

export default function Page() {
  return <Shell><PaidSettings /></Shell>;
}
