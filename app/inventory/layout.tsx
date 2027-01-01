import { AppGate } from "@/components/layout/app-gate";

/** The browser offers to install this app, not the whole suite, from the first paint */
export const metadata = { manifest: "/manifest.json?app=inventory" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppGate module="inventory">{children}</AppGate>;
}
