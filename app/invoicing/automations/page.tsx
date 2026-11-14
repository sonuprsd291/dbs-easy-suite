import { Shell } from "@/components/invoices/shared";
import { RulesPage } from "@/components/automations/rules-page";

export default function InvoicingAutomationsPage() {
  return <Shell><RulesPage app="invoice" /></Shell>;
}
