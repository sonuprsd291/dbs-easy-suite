/**
 * Turns a voice recording into something WhatsApp accepts as a voice note.
 * Chrome and Edge record Opus audio inside WebM, which WhatsApp refuses; WhatsApp wants the same
 * Opus audio inside an Ogg file. This copies the audio packets across (no re-encoding, so it is instant
 * and lossless). Pure and browser-safe.
 */

// ---- WebM (EBML) reading ----

function vint(b: Uint8Array, p: number, keepMarker: boolean): { v: number; len: number; unknown: boolean } {
  const first = b[p];
  let len = 1, mask = 0x80;
  while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
  if (len > 8) throw new Error("bad vint");
  let v = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 0xff) allOnes = false; }
  return { v, len, unknown: allOnes };
}

// Containers we step into rather than over: Segment, Cluster, Tracks, TrackEntry, BlockGroup
const MASTER = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]);

function readWebm(b: Uint8Array): { head: Uint8Array | null; channels: number; packets: Uint8Array[] } {
  let p = 0, head: Uint8Array | null = null, channels = 1, audioTrack = -1;
  const packets: Uint8Array[] = [];
  while (p < b.length - 2) {
    let id, size;
    try { id = vint(b, p, true); size = vint(b, p + id.len, false); } catch { break; }
    const start = p + id.len + size.len;
    if (MASTER.has(id.v)) { p = start; continue; }
    const end = size.unknown ? b.length : Math.min(b.length, start + size.v);
    if (id.v === 0x63a2) head = b.slice(start, end); // CodecPrivate = OpusHead
    else if (id.v === 0x9f) channels = b[start] || 1; // Channels
    else if (id.v === 0xd7 && audioTrack < 0) audioTrack = b[start]; // TrackNumber
    else if (id.v === 0xa3 || id.v === 0xa1) { // SimpleBlock / Block
      const track = vint(b, start, false);
      const hdr = start + track.len + 3; // track, 16-bit timecode, flags
      const lacing = (b[start + track.len + 2] >> 1) & 3;
      if (lacing === 0 && (audioTrack < 0 || track.v === audioTrack)) packets.push(b.slice(hdr, end));
    }
    p = end;
  }
  return { head, channels, packets };
}

// ---- Ogg writing ----

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let r = i << 24; for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; t[i] = r >>> 0; }
  return t;
})();
function crc32(d: Uint8Array) { let c = 0; for (let i = 0; i < d.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ d[i]) & 0xff]) >>> 0; return c; }

/** Samples (at 48 kHz) in one Opus packet, from its TOC byte. */
export function opusSamples(pkt: Uint8Array): number {
  if (!pkt.length) return 0;
  const toc = pkt[0], cfg = toc >> 3;
  const ms = cfg < 12 ? [10, 20, 40, 60][cfg % 4] : cfg < 16 ? [10, 20][cfg % 2] : [2.5, 5, 10, 20][cfg % 4];
  const c = toc & 3;
  const frames = c === 0 ? 1 : c < 3 ? 2 : (pkt[1] ?? 0) & 0x3f;
  return Math.round(ms * 48) * frames;
}

function page(packets: Uint8Array[], granule: number, seq: number, serial: number, flags: number): Uint8Array {
  const lacing: number[] = [];
  for (const p of packets) { let n = p.length; while (n >= 255) { lacing.push(255); n -= 255; } lacing.push(n); }
  const body = packets.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(27 + lacing.length + body);
  const v = new DataView(out.buffer);
  out.set([0x4f, 0x67, 0x67, 0x53, 0, flags]); // "OggS", version, flags
  v.setUint32(6, granule % 2 ** 32, true); v.setUint32(10, Math.floor(granule / 2 ** 32), true);
  v.setUint32(14, serial, true); v.setUint32(18, seq, true);
  out[26] = lacing.length; out.set(lacing, 27);
  let o = 27 + lacing.length;
  for (const p of packets) { out.set(p, o); o += p.length; }
  v.setUint32(22, crc32(out), true);
  return out;
}

function opusHead(channels: number): Uint8Array {
  const h = new Uint8Array(19), v = new DataView(h.buffer);
  h.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, channels]); // "OpusHead", version 1
  v.setUint16(10, 312, true); v.setUint32(12, 48000, true);
  return h;
}

/** WebM/Opus bytes → Ogg/Opus bytes. Throws if there is no Opus audio inside. */
export function webmToOgg(webm: Uint8Array): Uint8Array {
  const { head, channels, packets } = readWebm(webm);
  if (!packets.length) throw new Error("No audio found in the recording");
  const serial = (Math.random() * 2 ** 32) >>> 0;
  const vendor = new TextEncoder().encode("dbs-suite");
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(new TextEncoder().encode("OpusTags")); new DataView(tags.buffer).setUint32(8, vendor.length, true); tags.set(vendor, 12);
  const pages = [page([head && head.length >= 19 ? head : opusHead(channels)], 0, 0, serial, 0x02), page([tags], 0, 1, serial, 0)];
  let granule = 0, seq = 2, batch: Uint8Array[] = [], segs = 0;
  for (let i = 0; i < packets.length; i++) {
    const p = packets[i];
    const need = Math.floor(p.length / 255) + 1;
    if (batch.length && segs + need > 255) { pages.push(page(batch, granule, seq++, serial, 0)); batch = []; segs = 0; }
    batch.push(p); segs += need; granule += opusSamples(p);
  }
  pages.push(page(batch, granule, seq, serial, 0x04));
  const total = pages.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of pages) { out.set(p, o); o += p.length; }
  return out;
}
