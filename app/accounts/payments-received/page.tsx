import { ReadGate, Shell } from "@/components/accounts/shared";
import { PaymentsReceived } from "@/components/accounts/lists";

export default function Page() {
  return <Shell><ReadGate><PaymentsReceived /></ReadGate></Shell>;
}
