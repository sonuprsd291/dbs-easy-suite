import { ReadGate, Shell } from "@/components/accounts/shared";
import { PaymentsMade } from "@/components/accounts/lists";

export default function Page() {
  return <Shell><ReadGate><PaymentsMade /></ReadGate></Shell>;
}
