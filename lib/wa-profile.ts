import { getWAConfig, META_GRAPH_VERSION } from "./config";

const GRAPH = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

export interface WaProfile {
  number: {
    id: string; displayPhone: string; verifiedName: string; quality: string; nameStatus: string;
    tier: string; platform: string; mode: string; codeVerification: string; wabaId: string;
  };
  profile: { about: string; description: string; email: string; address: string; vertical: string; websites: string[]; pictureUrl: string };
}

export async function graph(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${GRAPH}/${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000), cache: "no-store" });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d?.error?.message || `WhatsApp returned ${res.status}`);
  return d;
}

function creds() {
  const { phoneNumberId, accessToken, wabaId } = getWAConfig();
  if (!phoneNumberId || !accessToken) throw Object.assign(new Error("Add the Phone Number ID and Access Token above first"), { status: 400 });
  return { phoneNumberId, accessToken, wabaId };
}

export async function getWaProfile(): Promise<WaProfile> {
  const { phoneNumberId: id, accessToken: t, wabaId } = creds();
  const [n, p] = await Promise.all([
    graph(`${id}?fields=verified_name,display_phone_number,quality_rating,name_status,messaging_limit_tier,platform_type,account_mode,code_verification_status`, t),
    graph(`${id}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical`, t).catch(() => ({ data: [] })),
  ]);
  const b = (p.data?.[0] ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    number: {
      id, wabaId, displayPhone: s(n.display_phone_number), verifiedName: s(n.verified_name), quality: s(n.quality_rating),
      nameStatus: s(n.name_status), tier: s(n.messaging_limit_tier), platform: s(n.platform_type), mode: s(n.account_mode), codeVerification: s(n.code_verification_status),
    },
    profile: {
      about: s(b.about), description: s(b.description), email: s(b.email), address: s(b.address), vertical: s(b.vertical),
      websites: Array.isArray(b.websites) ? b.websites.map(String) : [], pictureUrl: s(b.profile_picture_url),
    },
  };
}

export async function updateWaProfile(p: Partial<WaProfile["profile"]>): Promise<void> {
  const { phoneNumberId: id, accessToken: t } = creds();
  const body: Record<string, unknown> = { messaging_product: "whatsapp" };
  if (p.about !== undefined) body.about = p.about.slice(0, 139);
  if (p.description !== undefined) body.description = p.description.slice(0, 512);
  if (p.email !== undefined) body.email = p.email.slice(0, 128);
  if (p.address !== undefined) body.address = p.address.slice(0, 256);
  if (p.vertical !== undefined && p.vertical) body.vertical = p.vertical;
  if (p.websites !== undefined) body.websites = p.websites.filter(Boolean).slice(0, 2);
  await graph(`${id}/whatsapp_business_profile`, t, { method: "POST", body: JSON.stringify(body) });
}
