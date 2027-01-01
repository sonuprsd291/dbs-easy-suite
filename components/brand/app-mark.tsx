import { APP_ICON_V, type AppId } from "@/lib/apps";

/** An app's own icon (public/pwa/<id>.svg) on its white tile. Size and corner radius come from `className`. */
export function AppMark({ id, className = "size-8 rounded-lg" }: { id: AppId | "chat"; className?: string }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center bg-white ring-1 ring-black/10 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/pwa/${id}.svg?v=${APP_ICON_V}`} alt="" className="size-[72%]" />
    </span>
  );
}
