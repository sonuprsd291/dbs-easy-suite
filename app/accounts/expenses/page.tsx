import { Suspense } from "react";
import { Shell } from "@/components/accounts/shared";
import { ExpensesList } from "@/components/accounts/expenses";

export default function Page() {
  return <Shell><Suspense><ExpensesList kind="expense" /></Suspense></Shell>;
}
