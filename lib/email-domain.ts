/** Is a sending domain set up so inboxes trust it? Reads its public SPF, DKIM and DMARC records and says what to fix. */
import { Resolver } from "node:dns/promises";
import { emailDomain } from "@/lib/mail-detect";

export type Check = { id: "spf" | "dkim" | "dmarc" | "free"; label: string; state: "good" | "warn" | "bad" | "unknown"; text: string; fix?: { host: string; value: string } };
export type Txt = (name: string) => Promise<string[]>;

/** What each provider's records look like. `include` is only set where the provider has one value for everybody. */
const PROVIDERS: { host: RegExp; name: string; spf: RegExp; include?: string; selectors: string[] }[] = [
  { host: /(^|\.)(gmail|google|googlemail)\.com$/, name: "Google", spf: /_spf\.google\.com/, include: "_spf.google.com", selectors: ["google"] },
  { host: /\.(office365|outlook)\.com$/, name: "Microsoft 365", spf: /spf\.protection\.outlook\.com/, include: "spf.protection.outlook.com", selectors: ["selector1", "selector2"] },
  { host: /\.zoho(mail|cloud)?\.[a-z.]+$/, name: "Zoho", spf: /zoho/, selectors: ["zmail", "zoho", "zohomail"] },
  { host: /\.hostinger\.[a-z.]+$/, name: "Hostinger", spf: /_spf\.mail\.hostinger\.com/, include: "_spf.mail.hostinger.com", selectors: ["hostingermail-a", "hostingermail-b", "hostingermail-c"] },
  { host: /\.titan\.email$/, name: "Titan", spf: /titan\.email|secureserver\.net/, selectors: ["titan1", "titan2", "secureserver1", "secureserver2"] },
  { host: /\.secureserver\.net$/, name: "GoDaddy", spf: /secureserver\.net/, include: "secureserver.net", selectors: ["secureserver1", "secureserver2"] },
];
const COMMON_SELECTORS = ["default", "mail", "dkim", "s1", "s2", "k1", "google", "selector1", "selector2"];
const FREE = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|rediffmail|icloud|aol|proton|protonmail|zohomail)\.[a-z.]+$/;

const resolver = new Resolver({ timeout: 4000, tries: 2 });
const lookup: Txt = (name) => resolver.resolveTxt(name).then((r) => r.map((x) => x.join("")), (e: { code?: string }) => { if (["ENOTFOUND", "ENODATA"].includes(e?.code ?? "")) return []; throw e; });
const hasMail = (d: string) => resolver.resolveMx(d).then((r) => r.length > 0, () => false);

export async function checkDomain(address: string, smtpHost: string, txt: Txt = lookup, exists: (d: string) => Promise<boolean> = txt === lookup ? hasMail : async () => true): Promise<{ domain: string; provider: string | null; checks: Check[] }> {
  const domain = emailDomain(address) ?? "", host = smtpHost.toLowerCase();
  if (FREE.test(domain)) {
    return { domain, provider: null, checks: [{ id: "free", label: "Free email address", state: "warn", text: `${domain} belongs to the email company, so you can't set it up for marketing, and campaigns from it often go to spam. Send from an address on your own domain, like info@yourbusiness.com.` }] };
  }
  // This mailbox gets mail, so a domain with no mail servers means the lookup isn't working here, not that records are missing
  if (!(await exists(domain))) txt = async () => { throw new Error("dns"); };
  const p = PROVIDERS.find((x) => x.host.test(host));
  const [spf, dkim, dmarc] = await Promise.all([spfCheck(), dkimCheck(), dmarcCheck()].map((c, i) => c.catch((): Check => ({ id: (["spf", "dkim", "dmarc"] as const)[i], label: LABEL[i], state: "unknown", text: "Couldn't look this up just now. Try again in a minute." }))));
  return { domain, provider: p?.name ?? null, checks: [spf, dkim, dmarc] };

  async function spfCheck(): Promise<Check> {
    const base = { id: "spf" as const, label: LABEL[0] }, who = p?.name ?? "your email provider";
    const found = (await txt(domain)).filter((r) => /^v=spf1(\s|$)/i.test(r));
    if (!found.length) return { ...base, state: "bad", text: `Missing. Without it, inboxes can't tell that ${who} may send for ${domain}.${p?.include ? "" : ` Copy the SPF value from ${who}'s help page.`}`, ...(p?.include ? { fix: { host: "@", value: `v=spf1 include:${p.include} ~all` } } : {}) };
    if (found.length > 1) return { ...base, state: "bad", text: `There are ${found.length} SPF records, and only one is allowed, so inboxes ignore them all. Join them into one.` };
    if (p && !p.spf.test(found[0].toLowerCase())) return { ...base, state: "warn", text: `Found, but it doesn't mention ${p.name}, which sends your email.${p.include ? ` Add include:${p.include} to it, before the last part (~all or -all).` : ` Add the part ${p.name} gives you.`}` };
    return { ...base, state: "good", text: p ? `Set up for ${p.name}.` : `Found. Check that it covers your server, ${host}.` };
  }
  async function dkimCheck(): Promise<Check> {
    const base = { id: "dkim" as const, label: LABEL[1] };
    const names = [...new Set([...(p?.selectors ?? []), ...COMMON_SELECTORS])];
    const hits = await Promise.all(names.map((n) => txt(`${n}._domainkey.${domain}`).then((r) => r.some((x) => /(^|;)\s*p=[A-Za-z0-9+/]/.test(x)), () => null)));
    if (hits.includes(true)) return { ...base, state: "good", text: `Found (${names[hits.indexOf(true)]}). Your emails can be signed.` };
    if (hits.every((x) => x === null)) throw new Error("dns");
    return { ...base, state: "unknown", text: `Not found under the usual names. It may use another name, so check in ${p?.name ?? "your email provider"}'s settings that DKIM is on.` };
  }
  async function dmarcCheck(): Promise<Check> {
    const base = { id: "dmarc" as const, label: LABEL[2] };
    // A subdomain follows its main domain's record when it has none of its own
    const parts = domain.split(".");
    for (let i = 0; i < parts.length - 1; i++) {
      const rec = (await txt(`_dmarc.${parts.slice(i).join(".")}`)).find((r) => /^v=DMARC1/i.test(r));
      if (!rec) continue;
      const policy = /;\s*p\s*=\s*(none|quarantine|reject)/i.exec(rec)?.[1].toLowerCase();
      if (!policy) return { ...base, state: "bad", text: "Found, but it has no policy (p=), so inboxes ignore it." };
      return { ...base, state: "good", text: policy === "none" ? "Set up to watch only (p=none). That's enough for Gmail." : `Set up: fakes of your address are ${policy === "reject" ? "refused" : "sent to spam"}.` };
    }
    return { ...base, state: "warn", text: "Missing. Gmail asks for it from anyone sending over 5,000 emails a day, and it helps below that too.", fix: { host: "_dmarc", value: "v=DMARC1; p=none;" } };
  }
}
const LABEL = ["SPF (who may send)", "DKIM (signature)", "DMARC (what to do with fakes)"];
