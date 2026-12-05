import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { ChatMsg, Spec } from "./types";
import { C, DISPLAY, TEXT } from "./theme";
import { BigText, Brackets, Product } from "./Hud";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const HookBeat: React.FC<{ screen: string; image?: string }> = ({ screen, image }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 11 } });
  const shake = f < 8 ? ((f * 53) % 13) - 6 : 0;
  return (
    <AbsoluteFill>
      <BigText text={screen} top={220} glitch />
      <Product src={image} x={240} y={640} w={600} h={600} style={{ transform: `scale(${interpolate(s, [0, 1], [1.35, 1])}) translate(${shake}px, ${-shake}px)` }} />
      <Brackets x={240} y={640} w={600} h={600} delay={5} />
    </AbsoluteFill>
  );
};

export const ChatBeat: React.FC<{ contact: string; messages: ChatMsg[] }> = ({ contact, messages }) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const enter = spring({ frame: f, fps, config: { damping: 15 } });
  const step = Math.max(10, Math.floor((durationInFrames * 0.8) / Math.max(1, messages.length)));
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute", left: 110, top: 200, width: 820, minHeight: 560, maxHeight: 1000, paddingBottom: 12, borderRadius: 56, overflow: "hidden",
          background: C.chatBg, boxShadow: `0 0 0 4px ${C.cyan}`, transform: `translateY(${interpolate(enter, [0, 1], [120, 0])}px)`, opacity: enter,
        }}
      >
        <div style={{ height: 130, background: "#f9fafb", borderBottom: "2px solid #d9dce1", display: "flex", alignItems: "center", gap: 24, padding: "0 40px", font: `700 44px ${TEXT}`, color: "#111" }}>
          <div style={{ width: 76, height: 76, borderRadius: 38, background: "linear-gradient(135deg,#f9a8d4,#a78bfa)" }} />
          {contact}
        </div>
        <div style={{ padding: "36px 36px", display: "flex", flexDirection: "column", gap: 24 }}>
          {messages.map((m, i) => {
            const at = 6 + i * step;
            const typing = m.from === "them" && f >= at - 12 && f < at;
            if (f < at && !typing) return null;
            const p = spring({ frame: f - at, fps, config: { damping: 14 } });
            const me = m.from === "me";
            return (
              <div
                key={i}
                style={{
                  alignSelf: me ? "flex-end" : "flex-start", maxWidth: "80%", padding: "22px 30px", borderRadius: 36,
                  background: me ? C.me : "#fff", color: me ? "#fff" : "#111", font: `500 42px/1.3 ${TEXT}`,
                  transform: typing ? "none" : `scale(${0.8 + 0.2 * p})`, transformOrigin: me ? "right bottom" : "left bottom",
                }}
              >
                {typing ? <span style={{ letterSpacing: 8, color: "#8a8f98" }}>{".".repeat(1 + (Math.floor(f / 5) % 3))}</span> : m.text}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const TurnBeat: React.FC<{ notice: string; product: string; image?: string; clip?: string }> = ({ notice, product, image, clip }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = spring({ frame: f, fps, config: { damping: 14 } });
  const reveal = interpolate(f, [8, 30], [0, 100], clamp);
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute", left: 80, width: 860, top: interpolate(n, [0, 1], [-220, 170]), borderRadius: 40, background: "rgba(255,255,255,.97)",
          padding: "30px 40px", display: "flex", gap: 28, alignItems: "center", boxShadow: "0 12px 40px rgba(0,0,0,.35)",
        }}
      >
        <svg width={90} height={90} viewBox="0 0 90 90" style={{ flex: "none" }}>
          <rect width={90} height={90} rx={22} fill={C.pink} />
          <path d="M45 20 L68 32 V58 L45 70 L22 58 V32 Z M22 32 L45 44 L68 32 M45 44 V70" fill="none" stroke="#fff" strokeWidth={5} strokeLinejoin="round" />
        </svg>
        <div style={{ color: "#111" }}>
          <div style={{ font: `800 40px ${TEXT}` }}>{notice}</div>
          <div style={{ font: `500 34px ${TEXT}`, color: "#555" }}>{product}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 190, top: 480, width: 700, height: 700, clipPath: `inset(0 0 ${100 - reveal}% 0)` }}>
        {clip ? (
          <div style={{ position: "absolute", inset: 0, borderRadius: 48, overflow: "hidden", boxShadow: `0 0 0 4px ${C.cyan}` }}>
            <OffthreadVideo src={clip} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </div>
        ) : (
          <Product src={image} x={0} y={0} w={700} h={700} />
        )}
      </div>
      {reveal < 100 ? <div style={{ position: "absolute", left: 160, width: 760, top: 480 + reveal * 7, height: 8, background: C.cyan, boxShadow: `0 0 30px ${C.cyan}` }} /> : null}
      <Brackets x={190} y={480} w={700} h={700} delay={26} />
    </AbsoluteFill>
  );
};

// "40 h" counts up from 0; values without a leading number ("IPX5") just appear.
function countUp(value: string, p: number): string {
  const m = value.match(/^([-−+]?)(\d+(?:[.,]\d+)?)(.*)$/);
  if (!m) return value;
  const num = parseFloat(m[2].replace(",", "."));
  const dec = (m[2].split(/[.,]/)[1] ?? "").length;
  const sep = m[2].includes(",") ? "," : ".";
  return m[1] + (num * p).toFixed(dec).replace(".", sep) + m[3];
}

export const SpecBeat: React.FC<{ specs: Spec[]; index: number; image?: string }> = ({ specs, index, image }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const spec = specs[index];
  const p = interpolate(f, [4, 22], [0, 1], { ...clamp, easing: (t) => 1 - (1 - t) ** 3 });
  const lbl = spring({ frame: f - 10, fps, config: { damping: 14 } });
  const line = interpolate(f, [0, 10], [0, 1], clamp);
  const img = spring({ frame: f, fps, config: { damping: 16 } });
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 60, right: 120, top: 210, textAlign: "center", font: `900 210px/1 ${DISPLAY}`, color: C.cyan, letterSpacing: -6, whiteSpace: "nowrap" }}>
        {countUp(spec.value, p)}
      </div>
      <div style={{ position: "absolute", left: 60, right: 120, top: 440, textAlign: "center", font: `700 54px/1.15 ${TEXT}`, color: C.cyanSoft, opacity: lbl, transform: `translateY(${(1 - lbl) * 30}px)` }}>
        {spec.label}
      </div>
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
        <line x1={510} y1={540} x2={510} y2={540 + 90 * line} stroke={C.cyan} strokeWidth={6} />
        <circle cx={510} cy={540} r={12} fill={C.cyan} />
      </svg>
      <Product src={image} x={230} y={640} w={560} h={540} style={{ transform: `scale(${0.9 + 0.1 * img})`, opacity: img }} />
      <div style={{ position: "absolute", left: 60, right: 120, top: 1205, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 16 }}>
        {specs.slice(0, index + 1).map((s, i) => (
          <div key={i} style={{ padding: "10px 24px", borderRadius: 40, font: `700 34px ${TEXT}`, background: i === index ? C.cyan : "rgba(79,209,197,.15)", color: i === index ? C.bg : C.cyanSoft }}>
            ✓ {s.value}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const CtaBeat: React.FC<{ screen: string; price?: string; image?: string }> = ({ screen, price, image }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 12 } });
  const pulse = 1 + 0.05 * Math.sin(f / 4);
  const bounce = Math.abs(Math.sin(f / 6)) * 30;
  return (
    <AbsoluteFill>
      <BigText text={screen} top={200} size={96} />
      <Product src={image} x={290} y={500} w={500} h={500} style={{ transform: `scale(${s})` }} />
      {price ? (
        <div style={{ position: "absolute", left: 60, right: 120, top: 1040, textAlign: "center", font: `900 150px/1 ${DISPLAY}`, color: C.pink, transform: `scale(${pulse})` }}>{price}</div>
      ) : null}
      <svg width={180} height={200} viewBox="0 0 180 200" style={{ position: "absolute", left: 90, top: 1330 + bounce }}>
        <path d="M90 10 V150 M30 95 L90 160 L150 95" stroke={C.cyan} strokeWidth={22} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </AbsoluteFill>
  );
};

export const ProductImage: React.FC<{ src: string }> = ({ src }) => <Img src={src} />;
