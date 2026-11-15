import { ReadGate, Shell } from "@/components/accounts/shared";
import { CustomersList } from "@/components/accounts/lists";

export default function Page() {
  return <Shell><ReadGate><CustomersList /></ReadGate></Shell>;
}
