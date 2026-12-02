import { Shell } from "@/components/hr/shared";
import { HrPayroll } from "@/components/hr/payroll";

export const metadata = { title: "Payroll" };

export default function Page() {
  return <Shell><HrPayroll /></Shell>;
}
