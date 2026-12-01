import { redirect } from "next/navigation";

/** /crm on its own opens the CRM's home page */
export default function CrmIndex() {
  redirect("/crm/pipeline");
}
