import React from "react";
import { Composition } from "remotion";
import { HudChat } from "./HudChat";
import { sampleProps } from "./sample";
import { FPS, HEIGHT, WIDTH, type VideoProps } from "./types";

export const Root: React.FC = () => (
  <Composition
    id="HudChat"
    component={HudChat as unknown as React.FC<Record<string, unknown>>}
    width={WIDTH}
    height={HEIGHT}
    fps={FPS}
    durationInFrames={300}
    defaultProps={sampleProps as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => ({
      durationInFrames: Math.max(1, (props as unknown as VideoProps).segments.reduce((n, s) => n + s.frames, 0)),
    })}
  />
);
