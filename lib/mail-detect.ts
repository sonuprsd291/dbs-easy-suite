/**
 * Smart email setup: from an email address, work out the provider (by the domain, else by its MX records) and its SMTP
 * server, so the admin only types the address and password. Unknown hosts are tried at mail.<domain> and smtp.<domain>.
 */
import { promises as dns } from "dns";

export type SmtpGuess = { host: string; port: number };
export type MailProviderInfo = {
  id: string;
  label: string;
  servers: SmtpGuess[];
  /** The normal password doesn't work: an App Password is needed */
  appPassword?: { why: string; url: string };
  /** A one-click sign-in exists for this provider */
  oneClick?: "microsoft" | "zoho";
  note?: string;
};

const ZOHO_TLD: Record<string, string> = { in: "in", eu: "eu", "com.au": "com.au", jp: "jp", "com.cn": "com.cn", sa: "sa", uk: "uk", ca: "ca" };

const P = {
  google: (): MailProviderInfo => ({
    id: "google", label: "Google Workspace / Gmail", servers: [{ host: "smtp.gmail.com", port: 587 }],
    appPassword: { why: "Google needs an App Password: turn on 2-Step Verification, then create one named “DBS”.", url: "https://myaccount.google.com/apppasswords" },
  }),
  microsoft: (): MailProviderInfo => ({
    id: "microsoft", label: "Microsoft 365 / Outlook", servers: [{ host: "smtp.office365.com", port: 587 }], oneClick: "microsoft",
    note: "Microsoft often switches SMTP sign-in off. Continue with Microsoft is easier and always works.",
  }),
  zoho: (tld = "com"): MailProviderInfo => ({
    id: "zoho", label: "Zoho Mail", servers: [{ host: tld === "ca" ? "smtp.zohocloud.ca" : `smtp.zoho.${tld}`, port: 465 }], oneClick: "zoho",
    note: "If two-step sign-in is on for this Zoho account, use an app-specific password (Zoho Accounts → Security → App Passwords).",
  }),
  titan: (): MailProviderInfo => ({ id: "titan", label: "Titan Email", servers: [{ host: "smtp.titan.email", port: 465 }] }),
  hostinger: (): MailProviderInfo => ({ id: "hostinger", label: "Hostinger Email", servers: [{ host: "smtp.hostinger.com", port: 465 }] }),
  godaddy: (): MailProviderInfo => ({ id: "godaddy", label: "GoDaddy Workspace Email", servers: [{ host: "smtpout.secureserver.net", port: 465 }] }),
  namecheap: (): MailProviderInfo => ({ id: "namecheap", label: "Namecheap Private Email", servers: [{ host: "mail.privateemail.com", port: 465 }] }),
  rediff: (): MailProviderInfo => ({ id: "rediff", label: "Rediffmail Pro", servers: [{ host: "smtp.rediffmailpro.com", port: 587 }, { host: "smtp.rediffmailpro.com", port: 465 }] }),
  yahoo: (): MailProviderInfo => ({
    id: "yahoo", label: "Yahoo Mail", servers: [{ host: "smtp.mail.yahoo.com", port: 465 }],
    appPassword: { why: "Yahoo needs an App Password: Account security → Generate app password.", url: "https://login.yahoo.com/account/security" },
  }),
  ionos: (): MailProviderInfo => ({ id: "ionos", label: "IONOS", servers: [{ host: "smtp.ionos.com", port: 587 }] }),
  fastmail: (): MailProviderInfo => ({
    id: "fastmail", label: "Fastmail", servers: [{ host: "smtp.fastmail.com", port: 465 }],
    appPassword: { why: "Fastmail needs an app password: Settings → Privacy & Security → App passwords.", url: "https://app.fastmail.com/settings/security/apps" },
  }),
  yandex: (): MailProviderInfo => ({ id: "yandex", label: "Yandex Mail", servers: [{ host: "smtp.yandex.com", port: 465 }] }),
  workmail: (region: string): MailProviderInfo => ({ id: "workmail", label: "Amazon WorkMail", servers: [{ host: `smtp.mail.${region}.awsapps.com`, port: 465 }] }),
};

/** Free addresses, known by their domain */
function byDomain(domain: string): MailProviderInfo | null {
  if (["gmail.com", "googlemail.com"].includes(domain)) return P.google();
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain)) return { ...P.microsoft(), label: "Outlook.com", servers: [{ host: "smtp-mail.outlook.com", port: 587 }] };
  if (/^yahoo\.[a-z.]+$/.test(domain) || domain === "ymail.com") return P.yahoo();
  const z = /^zoho(mail)?\.(.+)$/.exec(domain);
  if (z) return P.zoho(ZOHO_TLD[z[2]] ?? "com");
  return null;
}

/** Business domains, known by where their mail is delivered (MX) */
export function byMx(mx: string[]): MailProviderInfo | null {
  const has = (re: RegExp) => mx.some((h) => re.test(h.toLowerCase()));
  if (has(/(^|\.)(google|googlemail)\.com\.?$/)) return P.google();
  if (has(/\.mail\.protection\.outlook\.com\.?$|\.outlook\.com\.?$/)) return P.microsoft();
  const zoho = mx.map((h) => /\.zoho(?:mail)?\.([a-z.]+?)\.?$/.exec(h.toLowerCase())?.[1] ?? (/\.zohocloud\.ca\.?$/.test(h.toLowerCase()) ? "ca" : null)).find(Boolean);
  if (zoho) return P.zoho(ZOHO_TLD[zoho] ?? "com");
  if (has(/titan\.email\.?$/)) return P.titan();
  if (has(/hostinger\.[a-z.]+$/)) return P.hostinger();
  if (has(/secureserver\.net\.?$/)) return P.godaddy();
  if (has(/privateemail\.com\.?$/)) return P.namecheap();
  if (has(/rediffmail(pro)?\.com\.?$/)) return P.rediff();
  if (has(/yahoodns\.net\.?$/)) return P.yahoo();
  if (has(/(ionos|1and1|kundenserver)\.[a-z.]+$/)) return P.ionos();
  if (has(/messagingengine\.com\.?$/)) return P.fastmail();
  if (has(/yandex\.(net|ru|com)\.?$/)) return P.yandex();
  const aws = mx.map((h) => /inbound-smtp\.([a-z0-9-]+)\.amazonaws\.com\.?$/.exec(h.toLowerCase())?.[1]).find(Boolean);
  if (aws) return P.workmail(aws);
  return null;
}

export const emailDomain = (email: string) => {
  const m = /^[^\s@]+@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(email.trim());
  return m ? m[1].toLowerCase() : null;
};

/** The provider for this address. Unknown: the usual hosting servers of the domain itself (cPanel and most Indian hosts). */
export async function detectMail(email: string): Promise<MailProviderInfo | null> {
  const domain = emailDomain(email);
  if (!domain) return null;
  const known = byDomain(domain);
  if (known) return known;
  const mx = await dns.resolveMx(domain).then((r) => r.sort((a, b) => a.priority - b.priority).map((x) => x.exchange)).catch(() => [] as string[]);
  return byMx(mx) ?? {
    id: "other", label: "Your email host",
    servers: [{ host: `mail.${domain}`, port: 465 }, { host: `mail.${domain}`, port: 587 }, { host: `smtp.${domain}`, port: 587 }, { host: `smtp.${domain}`, port: 465 }],
    note: "We'll try your domain's usual mail servers. If that fails, your email host's help page lists the SMTP server.",
  };
}
