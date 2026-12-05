import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Word } from "./types";
import { C, DISPLAY } from "./theme";

// Group words into chunks of up to 3 words, breaking after punctuation.
export function chunkWords(words: Word[], max = 3): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= max || /[.,!?;:…]$/.test(w.text)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

export const Captions: React.FC<{ words: Word[]; top?: number }> = ({ words, top = 1250 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const chunks = chunkWords(words);
  let idx = -1;
  for (let i = 0; i < chunks.length; i++) if (t >= chunks[i][0].start) idx = i;
  if (idx < 0) return null;
  const chunk = chunks[idx];
  const startF = Math.round(chunk[0].start * fps);
  const s = spring({ frame: f - startF, fps, config: { damping: 14, mass: 0.5 } });
  return (
    <div
      style={{
        position: "absolute", left: 60, right: 120, top, textAlign: "center", font: `900 92px/1.05 ${DISPLAY}`,
        color: C.white, WebkitTextStroke: "16px #000", paintOrder: "stroke fill", transform: `scale(${0.85 + 0.15 * s})`,
      }}
    >
      {chunk.map((w, i) => (
        <span key={i} style={{ color: t >= w.start && t < (chunk[i + 1]?.start ?? Infinity) ? C.cyan : C.white }}>
          {w.text}{i < chunk.length - 1 ? " " : ""}
        </span>
      ))}
    </div>
  );
};
