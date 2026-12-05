import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA } from "./config.js";
import type { ProductData } from "./scrape.js";

export type Script = {
  product_short: string;
  hooks: { screen: string; voice: string }[];
  chat: { contact: string; messages: { from: "them" | "me"; text: string }[]; voice: string };
  turn: { notice: string; voice: string };
  specs: { value: string; label: string; voice: string }[];
  cta: { screen: string; voice: string };
};

const line = (max: number) => ({ type: "string", minLength: 2, maxLength: max });
export const scriptSchema = (hooks: number) => ({
  type: "object",
  additionalProperties: false,
  required: ["product_short", "hooks", "chat", "turn", "specs", "cta"],
  properties: {
    product_short: line(28),
    hooks: {
      type: "array", minItems: hooks, maxItems: hooks,
      items: { type: "object", additionalProperties: false, required: ["screen", "voice"], properties: { screen: line(48), voice: line(110) } },
    },
    chat: {
      type: "object", additionalProperties: false, required: ["contact", "messages", "voice"],
      properties: {
        contact: line(20),
        messages: {
          type: "array", minItems: 3, maxItems: 4,
          items: { type: "object", additionalProperties: false, required: ["from", "text"], properties: { from: { type: "string", enum: ["them", "me"] }, text: line(70) } },
        },
        voice: line(220),
      },
    },
    turn: { type: "object", additionalProperties: false, required: ["notice", "voice"], properties: { notice: line(30), voice: line(110) } },
    specs: {
      type: "array", minItems: 3, maxItems: 3,
      items: { type: "object", additionalProperties: false, required: ["value", "label", "voice"], properties: { value: line(9), label: line(34), voice: line(110) } },
    },
    cta: { type: "object", additionalProperties: false, required: ["screen", "voice"], properties: { screen: line(30), voice: line(110) } },
  },
});

// Short on purpose: it replaces Claude Code's much larger default system prompt.
export const SYSTEM = `You write voiceover scripts for vertical TikTok Shop affiliate ads for Spain.
Language: Spanish from Spain, tuteo, colloquial and natural, like a real person talking. No emojis, hashtags or quotes.
Video beats, in order: hook, chat story, turn, 3 spec callouts, call to action. Total voice about 25-35 seconds.
Emotion first, specs as proof: frustration, relief, pride, care, belonging.
- hooks: each one a different angle (shock or curiosity; personal confession; bold question or call-out). Sensational but true. voice max 12 words; screen is the big on-screen text, max 6 words, not identical to voice.
- chat: a messaging conversation between the narrator ("me") and someone close (contact like Mamá, Lucía, Mi novio) that shows the problem; 3-4 short messages. chat.voice narrates the problem in first person, max 28 words.
- turn: the moment the product arrives. notice like "Paquete entregado". voice max 12 words.
- specs: exactly 3, ONLY facts present in the listing. value max 8 characters ("40 h", "−35 dB", "IPX5", "USB-C"). label max 32 characters, a benefit. voice max 12 words, emotional benefit of that fact.
- cta: send viewers to the product link / orange cart below. Mild urgency without fake scarcity. screen max 5 words, voice max 12 words.
Voice lines are read by a text-to-speech engine: write numbers and units as words ("cuarenta horas").
Never invent discounts, stock limits, awards, certifications, health claims or numbers not in the listing. Never say "100%", "garantizado" or "el mejor del mundo".`;

export function buildPrompt(p: ProductData, hooks: number): string {
  return [
    `Write the script with ${hooks} hooks for this product.`,
    `TITLE: ${p.title}`,
    p.price ? `PRICE: ${p.price}` : "",
    `DESCRIPTION:\n${p.description.slice(0, 2500)}`,
    p.details ? `OTHER PAGE TEXT (may contain specs and noise):\n${p.details.slice(0, 3000)}` : "",
  ].filter(Boolean).join("\n\n");
}

// Compact shape description: cheaper than --json-schema, which adds a tool definition and a second turn.
export const SHAPE = (hooks: number) => `Reply with ONLY this JSON (no markdown), all text in Spanish:
{"product_short":"","hooks":[{"screen":"","voice":""} x${hooks}],"chat":{"contact":"","messages":[{"from":"them|me","text":""} x3-4],"voice":""},"turn":{"notice":"","voice":""},"specs":[{"value":"","label":"","voice":""} x3],"cta":{"screen":"","voice":""}}`;

const str = (v: unknown, max: number): string => {
  if (typeof v !== "string" || !v.trim()) throw new Error("missing text");
  const t = v.trim().replace(/\s+/g, " ");
  return t.length <= max ? t : t.slice(0, max).replace(/\s+\S*$/, "");
};

// Checks the reply's shape and trims over-long lines so they fit on screen.
export function validateScript(raw: unknown, hooks: number): Script {
  const r = raw as any;
  if (!r || typeof r !== "object") throw new Error("not an object");
  if (!Array.isArray(r.hooks) || r.hooks.length < hooks) throw new Error("too few hooks");
  if (!Array.isArray(r.specs) || r.specs.length < 3) throw new Error("too few specs");
  if (!Array.isArray(r.chat?.messages) || r.chat.messages.length < 2) throw new Error("chat too short");
  return {
    product_short: str(r.product_short, 28),
    hooks: r.hooks.slice(0, hooks).map((h: any) => ({ screen: str(h.screen, 48), voice: str(h.voice, 160) })),
    chat: {
      contact: str(r.chat.contact, 20),
      messages: r.chat.messages.slice(0, 4).map((m: any) => ({ from: m.from === "me" ? "me" : "them", text: str(m.text, 80) })),
      voice: str(r.chat.voice, 260),
    },
    turn: { notice: str(r.turn?.notice, 30), voice: str(r.turn?.voice, 160) },
    specs: r.specs.slice(0, 3).map((x: any) => ({ value: str(x.value, 9), label: str(x.label, 36), voice: str(x.voice, 160) })),
    cta: { screen: str(r.cta?.screen, 30), voice: str(r.cta?.voice, 160) },
  };
}

export function parseReply(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t);
}

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; model: string };
export type DirectorResult = { script: Script; usage: Usage };

function runClaude(args: string[], prompt: string): Promise<any> {
  const cwd = path.join(DATA, "claude-cwd"); // empty folder: no CLAUDE.md or project settings get loaded
  fs.mkdirSync(cwd, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 240_000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => reject(new Error(`Could not start Claude Code (${e.message}). Is the "claude" command installed?`)));
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(stdout);
        if (res.is_error) return reject(new Error(`Claude: ${String(res.result ?? res.subtype).slice(0, 400)}`));
        resolve(res);
      } catch {
        reject(new Error(`Claude Code exited with code ${code}: ${(stderr || stdout).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

const addUsage = (acc: Usage, res: any): Usage => {
  const u = res.usage ?? {};
  return {
    input: acc.input + (u.input_tokens ?? 0), output: acc.output + (u.output_tokens ?? 0),
    cacheRead: acc.cacheRead + (u.cache_read_input_tokens ?? 0), cacheWrite: acc.cacheWrite + (u.cache_creation_input_tokens ?? 0),
    model: Object.keys(res.modelUsage ?? {})[0] ?? acc.model,
  };
};

export async function writeScript(p: ProductData, opts: { model: string; effort: string; hooks: number }): Promise<DirectorResult> {
  const base = ["-p", "--output-format", "json", "--model", opts.model, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence"];
  if (opts.effort) base.push("--effort", opts.effort);
  const prompt = buildPrompt(p, opts.hooks);
  let usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, model: opts.model };
  // Lean path: one turn, plain JSON.
  const res = await runClaude([...base, "--system-prompt", SYSTEM + "\n" + SHAPE(opts.hooks)], prompt);
  usage = addUsage(usage, res);
  try {
    return { script: validateScript(parseReply(String(res.result ?? "")), opts.hooks), usage };
  } catch {
    // Rare: malformed reply. Retry once with an enforced schema.
    const res2 = await runClaude([...base, "--system-prompt", SYSTEM, "--json-schema", JSON.stringify(scriptSchema(opts.hooks))], prompt);
    usage = addUsage(usage, res2);
    return { script: validateScript(res2.structured_output ?? parseReply(String(res2.result ?? "")), opts.hooks), usage };
  }
}
