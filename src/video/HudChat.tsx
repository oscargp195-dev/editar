import React, { useEffect, useState } from "react";
import { AbsoluteFill, Html5Audio, Series, continueRender, delayRender } from "remotion";
import "@fontsource/archivo/800.css";
import "@fontsource/archivo/900.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import type { Segment, VideoProps } from "./types";
import { Background, Flash } from "./Hud";
import { Captions } from "./Captions";
import { ChatBeat, CtaBeat, HookBeat, SpecBeat, TurnBeat } from "./Beats";

const Beat: React.FC<{ seg: Segment; p: VideoProps }> = ({ seg, p }) => {
  const img = (i: number) => (p.images.length ? p.images[i % p.images.length] : undefined);
  switch (seg.kind) {
    case "hook":
      return <HookBeat screen={seg.screen} image={img(0)} />;
    case "chat":
      return <ChatBeat contact={seg.contact} messages={seg.messages} />;
    case "turn":
      return <TurnBeat notice={seg.notice} product={p.product} image={img(0)} clip={p.clip} />;
    case "spec":
      return <SpecBeat specs={p.specs} index={seg.index} image={img(seg.index + 1)} />;
    case "cta":
      return <CtaBeat screen={seg.screen} price={p.price} image={img(0)} />;
  }
};

export const HudChat: React.FC<VideoProps> = (p) => {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    Promise.all([
      document.fonts.load("900 100px Archivo"),
      document.fonts.load("800 100px Archivo"),
      document.fonts.load("500 40px Inter"),
      document.fonts.load("700 40px Inter"),
    ]).finally(() => continueRender(handle));
  }, [handle]);
  return (
    <AbsoluteFill style={{ background: "#06141b" }}>
      <Background product={p.product} />
      <Series>
        {p.segments.map((seg, i) => (
          <Series.Sequence key={i} durationInFrames={seg.frames}>
            <Beat seg={seg} p={p} />
            <Captions words={seg.words} top={seg.kind === "cta" ? 1190 : 1300} />
            {seg.audio ? <Html5Audio src={seg.audio} /> : null}
            {i > 0 ? <Flash /> : null}
          </Series.Sequence>
        ))}
      </Series>
    </AbsoluteFill>
  );
};
