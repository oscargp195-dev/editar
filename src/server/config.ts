import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DATA = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, "data"));
export const JOBS = path.join(DATA, "jobs");
export const PORT = Number(process.env.PORT ?? 3000);
// Bound to localhost by default: Tailscale Serve publishes it to your tailnet only.
export const HOST = process.env.HOST ?? "127.0.0.1";
export const SELF_URL = `http://127.0.0.1:${PORT}`;
fs.mkdirSync(JOBS, { recursive: true });

export type Settings = {
  workerUrl: string;
  workerToken: string;
  voice: string; // VoiceStudio profile id or name; empty = let the worker pick a Spanish voice
  ttsModel: string;
  ttsSpeed: number;
  claudeModel: string; // sonnet | haiku | opus
  claudeEffort: string; // low | medium | high
  hooks: number;
  useCutout: boolean;
  useAlign: boolean;
  useClip: boolean;
  wol: { enabled: boolean; mac: string; broadcast: string; waitSeconds: number };
};

const DEFAULTS: Settings = {
  workerUrl: process.env.GPU_WORKER_URL ?? "http://192.168.1.26:8765",
  workerToken: process.env.GPU_WORKER_TOKEN ?? "",
  voice: "",
  ttsModel: "tts-1",
  ttsSpeed: 1.05,
  claudeModel: "sonnet",
  claudeEffort: "low",
  hooks: 3,
  useCutout: true,
  useAlign: true,
  useClip: false,
  wol: { enabled: false, mac: "", broadcast: "255.255.255.255", waitSeconds: 150 },
};

const FILE = path.join(DATA, "settings.json");

export function getSettings(): Settings {
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return { ...DEFAULTS, ...saved, wol: { ...DEFAULTS.wol, ...(saved.wol ?? {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const cur = getSettings();
  const next: Settings = { ...cur, ...patch, wol: { ...cur.wol, ...(patch.wol ?? {}) } };
  next.hooks = Math.min(5, Math.max(1, Math.round(Number(next.hooks) || 3)));
  next.ttsSpeed = Math.min(1.5, Math.max(0.7, Number(next.ttsSpeed) || 1));
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  return next;
}
