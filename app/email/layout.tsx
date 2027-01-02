import { tabIcon } from "@/lib/apps";
import { AppGate } from "@/components/layout/app-gate";

/** The browser shows this app's icon on the tab and offers to install this app, not the whole suite, from the first paint */
export const metadata = { manifest: "/manifest.json?app=email", icons: { icon: tabIcon("email") } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppGate module="email">{children}</AppGate>;
}
