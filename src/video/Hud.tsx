import React from "react";
import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, DISPLAY, TEXT } from "./theme";

export const Background: React.FC<{ product: string }> = ({ product }) => {
  const f = useCurrentFrame();
  const scan = (f * 9) % 2100;
  return (
    <AbsoluteFill style={{ background: `radial-gradient(120% 70% at 50% 40%, ${C.bg2}, ${C.bg})` }}>
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(rgba(79,209,197,.08) 2px, transparent 2px), linear-gradient(90deg, rgba(79,209,197,.08) 2px, transparent 2px)`,
          backgroundSize: "120px 120px",
          backgroundPosition: `0 ${(f * 0.6) % 120}px`,
        }}
      />
      <div style={{ position: "absolute", left: 0, right: 0, top: scan - 100, height: 4, background: C.cyan, opacity: 0.35 }} />
      <div style={{ position: "absolute", left: 60, top: 70, display: "flex", gap: 16, alignItems: "center", font: `600 26px ${TEXT}`, color: C.cyanSoft, letterSpacing: 2 }}>
        <span style={{ width: 16, height: 16, borderRadius: 8, background: C.pink, opacity: f % 30 < 18 ? 1 : 0.25 }} />
        ANÁLISIS · {product.toUpperCase()}
      </div>
    </AbsoluteFill>
  );
};

// Corner brackets that snap around a box.
export const Brackets: React.FC<{ x: number; y: number; w: number; h: number; delay?: number }> = ({ x, y, w, h, delay = 0 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f - delay, fps, config: { damping: 14 } });
  const pad = interpolate(s, [0, 1], [70, 0]);
  const L = 70;
  const st: React.CSSProperties = { position: "absolute", width: L, height: L, borderColor: C.cyan, borderStyle: "solid", opacity: s };
  return (
    <>
      <div style={{ ...st, left: x - pad, top: y - pad, borderWidth: "6px 0 0 6px" }} />
      <div style={{ ...st, left: x + w - L + pad, top: y - pad, borderWidth: "6px 6px 0 0" }} />
      <div style={{ ...st, left: x - pad, top: y + h - L + pad, borderWidth: "0 0 6px 6px" }} />
      <div style={{ ...st, left: x + w - L + pad, top: y + h - L + pad, borderWidth: "0 6px 6px 0" }} />
    </>
  );
};

// A product photo, framed as a glowing card (photos rarely have clean backgrounds).
export const Product: React.FC<{ src?: string; x: number; y: number; w: number; h: number; style?: React.CSSProperties }> = ({ src, x, y, w, h, style }) => (
  <div
    style={{
      position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 48, overflow: "hidden",
      background: "#ffffff", boxShadow: `0 0 0 4px ${C.cyan}, 0 0 80px rgba(79,209,197,.45)`, ...style,
    }}
  >
    {src ? <Img src={src} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : null}
  </div>
);

export const BigText: React.FC<{ text: string; top: number; size?: number; color?: string; glitch?: boolean }> = ({ text, top, size = 104, color = C.white, glitch }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 12, mass: 0.6 } });
  const j = glitch && f < 10 ? ((f * 37) % 11) - 5 : 0;
  return (
    <div
      style={{
        position: "absolute", left: 60, right: 120, top, textAlign: "center", font: `900 ${size}px/1.02 ${DISPLAY}`,
        letterSpacing: -2, color, textTransform: "uppercase", transform: `scale(${interpolate(s, [0, 1], [1.5, 1])}) translateX(${j}px)`,
        textWrap: "balance",
        textShadow: glitch && f < 10 ? `${-j * 2}px 0 ${C.pink}, ${j * 2}px 0 ${C.cyan}` : "0 6px 0 rgba(0,0,0,.35)",
      }}
    >
      {text}
    </div>
  );
};

export const Flash: React.FC = () => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, 5], [0.55, 0], { extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ background: C.cyan, opacity: o, pointerEvents: "none" }} />;
};
