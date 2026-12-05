import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProps, mapWords, voiceLines } from "../src/server/timeline.js";
import { chunkWords } from "../src/video/Captions.js";
import type { Script } from "../src/server/director.js";

const script: Script = {
  product_short: "Pro X",
  hooks: [{ screen: "A", voice: "uno dos" }, { screen: "B", voice: "tres" }, { screen: "C", voice: "cuatro" }],
  chat: { contact: "Mamá", messages: [{ from: "them", text: "hola" }, { from: "me", text: "ey" }, { from: "them", text: "mira" }], voice: "historia corta" },
  turn: { notice: "Paquete entregado", voice: "llegó" },
  specs: [{ value: "40 h", label: "batería", voice: "dura" }, { value: "IPX5", label: "agua", voice: "moja" }, { value: "USB-C", label: "carga", voice: "rápido" }],
  cta: { screen: "Toca el carrito", voice: "corre" },
};

test("mapWords keeps the script's words and uses whisper timing when counts match", () => {
  const w = mapWords("hola mundo", [{ text: "Hola", start: 0.2, end: 0.5 }, { text: "mundo.", start: 0.6, end: 1 }], 1.2);
  assert.deepEqual(w.map((x) => x.text), ["hola", "mundo"]);
  assert.equal(w[1].start, 0.6);
});

test("mapWords spreads words over the spoken span when counts differ", () => {
  const w = mapWords("a b c d", [{ text: "ab", start: 1, end: 2 }], 5);
  assert.equal(w.length, 4);
  assert.equal(w[0].start, 1);
  assert.ok(Math.abs(w[3].end - 2) < 1e-9);
});

test("voiceLines lists every hook and the shared body once", () => {
  assert.deepEqual(voiceLines(script).map(([k]) => k), ["hook-1", "hook-2", "hook-3", "chat", "turn", "spec-1", "spec-2", "spec-3", "cta"]);
});

test("buildProps swaps only the hook and sizes beats from the audio", () => {
  const clips = { "hook-2": { file: "audio/hook-2.wav", seconds: 3, words: [] } };
  const p = buildProps({ script, clips, hook: 1, images: ["img-1.jpg"], price: "29,99 €", url: (f) => "http://x/" + f });
  assert.equal(p.segments[0].kind, "hook");
  assert.equal(p.segments[0].kind === "hook" && p.segments[0].screen, "B");
  assert.equal(p.segments[0].audio, "http://x/audio/hook-2.wav");
  assert.equal(p.segments[0].frames, Math.ceil(3.35 * 30));
  assert.equal(p.segments.length, 7);
  assert.equal(p.images[0], "http://x/img-1.jpg");
});

test("chunkWords breaks on punctuation and every three words", () => {
  const w = (t: string) => ({ text: t, start: 0, end: 0 });
  assert.deepEqual(chunkWords(["Hola,", "esto", "es", "una", "prueba"].map(w)).map((c) => c.length), [1, 3, 1]);
});

import { parseReply, validateScript } from "../src/server/director.js";
test("validateScript accepts a fenced reply and trims long lines", () => {
  const long = "palabra ".repeat(20);
  const raw = parseReply("```json\n" + JSON.stringify({ ...script, hooks: [...script.hooks, { screen: long, voice: "x y" }], cta: { screen: long, voice: "ya" } }) + "\n```");
  const s = validateScript(raw, 3);
  assert.equal(s.hooks.length, 3);
  assert.ok(s.cta.screen.length <= 30);
  assert.throws(() => validateScript({ ...script, specs: [] }, 3));
});
