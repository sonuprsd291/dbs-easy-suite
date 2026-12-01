import type { Metadata } from "next";
import { StatusScreen } from "@/components/system/status-screen";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <StatusScreen
      kind="notfound"
      title="We couldn't find that page"
      text="The link may be old, or the record was moved or deleted. Check the address, or head back to where you were."
    />
  );
}
