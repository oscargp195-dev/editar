// Pure helpers that turn a script + voice timings into Remotion props.
import type { Segment, VideoProps, Word } from "../video/types.js";
import { FPS } from "../video/types.js";
import type { Script } from "./director.js";
import type { RawWord } from "./worker.js";

export type Clip = { file: string; seconds: number; words: Word[] };

// Captions always show the script's words; whisper (when available) only supplies the timing.
export function mapWords(text: string, raw: RawWord[], seconds: number): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (raw.length === words.length) return words.map((w, i) => ({ text: w, start: raw[i].start, end: raw[i].end }));
  const from = raw.length ? raw[0].start : 0.1;
  const to = raw.length ? raw[raw.length - 1].end : Math.max(from + 0.5, seconds - 0.15);
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  let t = from;
  return words.map((w) => {
    const d = ((w.length + 1) / total) * (to - from);
    const out = { text: w, start: t, end: t + d };
    t += d;
    return out;
  });
}

export type VoiceKey = string; // hook-1..n, chat, turn, spec-1..3, cta
export function voiceLines(s: Script): [VoiceKey, string][] {
  return [
    ...s.hooks.map((h, i) => [`hook-${i + 1}`, h.voice] as [string, string]),
    ["chat", s.chat.voice],
    ["turn", s.turn.voice],
    ...s.specs.map((x, i) => [`spec-${i + 1}`, x.voice] as [string, string]),
    ["cta", s.cta.voice],
  ];
}

const frames = (seconds: number, min: number) => Math.ceil(Math.max(seconds + 0.35, min) * FPS);

export function buildSegments(s: Script, clips: Record<string, Clip>, hook: number, url: (f: string) => string): Segment[] {
  const c = (k: string) => clips[k] ?? { file: "", seconds: 0, words: [] };
  const base = (k: string, min: number) => ({ frames: frames(c(k).seconds, min), audio: c(k).file ? url(c(k).file) : undefined, words: c(k).words });
  return [
    { kind: "hook", screen: s.hooks[hook].screen, ...base(`hook-${hook + 1}`, 2.2) },
    { kind: "chat", contact: s.chat.contact, messages: s.chat.messages, ...base("chat", s.chat.messages.length * 1.2 + 1) },
    { kind: "turn", notice: s.turn.notice, ...base("turn", 2.4) },
    ...s.specs.map((_, i) => ({ kind: "spec" as const, index: i, ...base(`spec-${i + 1}`, 2.2) })),
    { kind: "cta", screen: s.cta.screen, ...base("cta", 3) },
  ];
}

export function buildProps(opts: { script: Script; clips: Record<string, Clip>; hook: number; images: string[]; price?: string; clip?: string; url: (f: string) => string }): VideoProps {
  const { script, clips, hook, url } = opts;
  return {
    product: script.product_short,
    price: opts.price,
    images: opts.images.map(url),
    clip: opts.clip ? url(opts.clip) : undefined,
    specs: script.specs.map(({ value, label }) => ({ value, label })),
    segments: buildSegments(script, clips, hook, url),
  };
}
