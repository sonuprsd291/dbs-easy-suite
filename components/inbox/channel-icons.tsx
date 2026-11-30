/** Small channel marks for the inbox (simple outlines, sized like lucide icons) */
type P = { className?: string };
const base = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, viewBox: "0 0 24 24", "aria-hidden": true };

export const InstagramIcon = ({ className }: P) => (
  <svg {...base} className={className}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" /></svg>
);
export const MessengerIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M12 3C7 3 3 6.7 3 11.3c0 2.6 1.3 4.9 3.3 6.4V21l3-1.7c.9.3 1.8.4 2.7.4 5 0 9-3.7 9-8.3S17 3 12 3z" /><path d="m7.5 13.5 3-3 2.3 2 3.7-3.5" /></svg>
);
export const FacebookIcon = ({ className }: P) => (
  <svg {...base} className={className}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M15 8h-1.5A1.5 1.5 0 0 0 12 9.5V21M9.5 13h5" /></svg>
);
export const WhatsAppIcon = ({ className }: P) => (
  <svg {...base} className={className}><path d="M3.5 20.5 5 16.3A8.5 8.5 0 1 1 8 19z" /><path d="M9 9.5c0 2.5 2.5 5 5 5l1-1.2-1.6-.9-.8.6a4 4 0 0 1-2.1-2.1l.6-.8-.9-1.6z" /></svg>
);

export type ChannelId = "whatsapp" | "instagram" | "messenger";
export const CHANNELS: Record<ChannelId, { label: string; Icon: (p: P) => React.ReactElement; tone: string }> = {
  whatsapp: { label: "WhatsApp", Icon: WhatsAppIcon, tone: "bg-green-500 text-white" },
  instagram: { label: "Instagram", Icon: InstagramIcon, tone: "bg-gradient-to-br from-amber-400 via-pink-500 to-fuchsia-600 text-white" },
  messenger: { label: "Messenger", Icon: MessengerIcon, tone: "bg-gradient-to-br from-sky-500 to-violet-500 text-white" },
};
export const channelOf = (c: { channel?: string | null }): ChannelId => (c.channel === "instagram" || c.channel === "messenger" ? c.channel : "whatsapp");
