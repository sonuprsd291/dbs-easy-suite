import { Shell } from "@/components/hr/shared";
import { SelfService } from "@/components/hr/self";

export const metadata = { title: "My attendance" };

export default function Page() {
  return (
    <Shell>
      <div className="page flex-1 overflow-y-auto"><div className="mx-auto w-full max-w-md px-4 pb-28 pt-4 md:pt-8"><SelfService base="/api/hr/me" /></div></div>
    </Shell>
  );
}
