import { Shell } from "@/components/email/shared";
import { Segments } from "@/components/marketing/segments";

export const metadata = { title: "Segments" };
export default function Page() { return <Shell><Segments app="email" /></Shell>; }
