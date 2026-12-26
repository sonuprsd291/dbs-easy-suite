/** Voice notes to text: from the button in a chat, or by itself for new ones when switched on in Settings → AI. */
import fs from "fs";
import db, { settings } from "@/lib/db";
import { aiCanHear, aiTranscribe } from "@/lib/ai";
import { downloadMedia, waMediaPath } from "@/lib/whatsapp";

export const autoVoiceOn = () => settings.get("ai.autoVoice") === "1" && aiCanHear();
const MAX = 15 * 1024 * 1024;
const running = new Map<string, Promise<string>>();

/** Writes out one voice note and keeps the words on the message (asked once, however many people tap it). */
export function transcribeMessage(id: string): Promise<string> {
  const now = running.get(id);
  if (now) return now;
  const job = (async () => {
    const m = db.message.findById(id);
    if (!m || m.type !== "audio") throw new Error("Not a voice note");
    if (m.transcript) return m.transcript;
    if (!fs.existsSync(waMediaPath(id)) && !(m.mediaId && await downloadMedia(id))) throw new Error("The voice note isn't available any more");
    const data = fs.readFileSync(waMediaPath(id));
    if (data.length > MAX) throw new Error("This recording is too long");
    const text = (await aiTranscribe({ mime: m.mediaMime || "audio/ogg", data })).slice(0, 8000) || "(no clear speech)";
    db.message.setTranscript(id, text);
    return text;
  })().finally(() => running.delete(id));
  running.set(id, job);
  return job;
}
