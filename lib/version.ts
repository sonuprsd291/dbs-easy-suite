/** Version of this install, and a check for newer published releases. */
export const CURRENT_VERSION = process.env.APP_VERSION || "0.0.0";

const IMAGE = (process.env.CRM_IMAGE || "ghcr.io/sonuprsd291/dbs-easy-suite").replace(/^https?:\/\//, "");

export function parseSemver(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** >0 when a is newer than b. */
export function compareSemver(a: string, b: string): number {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

let cache: { at: number; latest: string | null } | null = null;
const TTL = 6 * 3600 * 1000;

/** Highest version tag of the public image on GitHub's registry, or null when it can't be reached. Cached for 6 hours. */
export async function latestVersion(): Promise<string | null> {
  if (cache && Date.now() - cache.at < TTL) return cache.latest;
  let latest: string | null = null;
  try {
    const [host, ...rest] = IMAGE.split("/");
    const repo = rest.join("/");
    if (host === "ghcr.io" && repo) {
      const t = await fetch(`https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull`, { signal: AbortSignal.timeout(8000) });
      const token = t.ok ? ((await t.json()) as { token?: string }).token : null;
      if (token) {
        const r = await fetch(`https://ghcr.io/v2/${repo}/tags/list?n=1000`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
        if (r.ok) {
          const tags = ((await r.json()) as { tags?: string[] }).tags ?? [];
          latest = tags.filter((x) => parseSemver(x)).sort((a, b) => compareSemver(b, a))[0] ?? null;
        }
      }
    }
  } catch { /* offline or registry down: no notice */ }
  cache = { at: Date.now(), latest };
  return latest;
}
