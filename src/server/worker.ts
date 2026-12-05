// Client for the GPU worker on the AI PC (voice, word timings, photo cutouts) plus Wake-on-LAN.
import dgram from "node:dgram";
import type { Settings } from "./config.js";

export type Health = { ok: boolean; voicestudio: boolean; align: boolean; cutout: boolean; error?: string };
export type RawWord = { text: string; start: number; end: number };

async function call(s: Settings, p: string, init: RequestInit = {}, timeoutMs = 120_000): Promise<Response> {
  const headers = new Headers(init.headers);
  if (s.workerToken) headers.set("x-worker-token", s.workerToken);
  const r = await fetch(s.workerUrl.replace(/\/$/, "") + p, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`GPU worker ${p} answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}

export async function health(s: Settings): Promise<Health> {
  try {
    return (await (await call(s, "/health", {}, 4000)).json()) as Health;
  } catch (e) {
    return { ok: false, voicestudio: false, align: false, cutout: false, error: (e as Error).message };
  }
}

export async function voices(s: Settings): Promise<{ id: string; name: string }[]> {
  return (await (await call(s, "/voices", {}, 15_000)).json()) as { id: string; name: string }[];
}

export async function tts(s: Settings, text: string): Promise<{ wav: Buffer; seconds: number; voice: string }> {
  const r = await call(s, "/tts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, voice: s.voice, model: s.ttsModel, speed: s.ttsSpeed }),
  });
  const wav = Buffer.from(await r.arrayBuffer());
  return { wav, seconds: Number(r.headers.get("x-duration")) || wavSeconds(wav), voice: r.headers.get("x-voice") ?? s.voice };
}

export async function align(s: Settings, wav: Buffer, text: string): Promise<RawWord[]> {
  const r = await call(s, "/align", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ audio_b64: wav.toString("base64"), text, language: "es" }),
  });
  return ((await r.json()) as { words: RawWord[] }).words;
}

export async function cutout(s: Settings, img: Buffer): Promise<Buffer> {
  const r = await call(s, "/cutout", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: new Uint8Array(img) });
  return Buffer.from(await r.arrayBuffer());
}

// Duration of a PCM WAV file from its header.
export function wavSeconds(buf: Buffer): number {
  if (buf.toString("ascii", 0, 4) !== "RIFF") return 0;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(off + 16);
    if (id === "data") return byteRate ? Math.min(size, buf.length - off - 8) / byteRate : 0;
    off += 8 + size + (size % 2);
  }
  return 0;
}

export function magicPacket(mac: string): Buffer {
  const hex = mac.replace(/[^0-9a-f]/gi, "");
  if (hex.length !== 12) throw new Error(`"${mac}" is not a MAC address`);
  const m = Buffer.from(hex, "hex");
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(m)]);
}

export function wake(s: Settings): Promise<void> {
  const pkt = magicPacket(s.wol.mac);
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket("udp4");
    sock.once("error", reject);
    sock.bind(() => {
      sock.setBroadcast(true);
      sock.send(pkt, 9, s.wol.broadcast || "255.255.255.255", (err) => {
        sock.close();
        err ? reject(err) : resolve();
      });
    });
  });
}

// Make sure the worker answers; wake the PC first if Wake-on-LAN is on.
export async function ensureWorker(s: Settings, say: (m: string) => void): Promise<Health> {
  let h = await health(s);
  if (h.ok) return h;
  if (!s.wol.enabled || !s.wol.mac) throw new Error(`The GPU PC does not answer at ${s.workerUrl} (${h.error ?? "no reply"}). Check that it is on and the worker is running.`);
  say("GPU PC is asleep: sending Wake-on-LAN packet");
  await wake(s);
  const until = Date.now() + s.wol.waitSeconds * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 5000));
    h = await health(s);
    if (h.ok) return h;
  }
  throw new Error(`Sent Wake-on-LAN but the GPU PC did not come up within ${s.wol.waitSeconds} s.`);
}
