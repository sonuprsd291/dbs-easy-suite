import { AppGate } from "@/components/layout/app-gate";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppGate module="inventory">{children}</AppGate>;
}
