import { Suspense } from "react";
import { ReadGate, Shell } from "@/components/accounts/shared";
import { ExpensesList } from "@/components/accounts/expenses";

export default function Page() {
  return <Shell><Suspense><ReadGate><ExpensesList kind="bill" /></ReadGate></Suspense></Shell>;
}
