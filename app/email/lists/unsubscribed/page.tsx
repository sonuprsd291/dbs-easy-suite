import { Shell } from "@/components/email/shared";
import { EmailSuppression } from "@/components/email/lists";

export const metadata = { title: "Do not email" };
export default function Page() { return <Shell><EmailSuppression /></Shell>; }
