import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { chatHref, type ChatRecord } from "@/lib/team-chat-types";

export function ShareInChat({ kind, id }: ChatRecord) {
  return (
    <Link href={chatHref("", { kind, id })} title="Share in Team Chat"
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted">
      <MessagesSquare aria-hidden className="size-4" />
      Share in chat
    </Link>
  );
}
