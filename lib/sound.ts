/** Short synthesized alert sounds (no audio files). Browsers only allow sound after a first tap or click, so we unlock on that. */
let ctx: AudioContext | null = null;
let unlocked = false;

const KEY = "crm.sound";
export function soundOn(): boolean { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } }
export function setSoundOn(on: boolean) { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* optional */ } }

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

/** Call once; the first tap/click/key anywhere lets later alerts make noise. */
export function installSoundUnlock() {
  if (typeof window === "undefined" || unlocked) return;
  const go = () => {
    unlocked = true;
    audio()?.resume().catch(() => {});
    for (const e of ["pointerdown", "keydown", "touchstart"]) window.removeEventListener(e, go);
  };
  for (const e of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(e, go, { passive: true });
}

function tone(c: AudioContext, freq: number, start: number, dur: number, vol = 0.18) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = "sine"; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(c.destination);
  o.start(start); o.stop(start + dur + 0.05);
}

let custom = "";
/** The team's own alert sound (Settings → Email & push), or "" to use the built-in chimes. */
export function setCustomSound(url: string) { custom = url || ""; }

/** With a custom sound, every alert plays it. Otherwise: lead = bright three-note rise; message = soft double blip; task = single ping. */
export function playAlert(kind: "lead" | "message" | "task") {
  if (!soundOn()) return;
  if (custom) {
    try { const a = new Audio(custom); a.volume = 1; a.play().catch(() => {}); } catch { /* blocked until first tap */ }
    return;
  }
  const c = audio();
  if (!c || c.state === "suspended" && !unlocked) return;
  c.resume().catch(() => {});
  const t = c.currentTime + 0.02;
  if (kind === "lead") { tone(c, 784, t, 0.22); tone(c, 988, t + 0.15, 0.22); tone(c, 1319, t + 0.30, 0.42, 0.22); }
  else if (kind === "task") tone(c, 988, t, 0.35, 0.16);
  else { tone(c, 880, t, 0.14, 0.12); tone(c, 880, t + 0.16, 0.2, 0.12); }
}
