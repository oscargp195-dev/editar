// Shared between the server (which builds the props) and the Remotion templates.
export type Word = { text: string; start: number; end: number }; // seconds, relative to the segment
export type ChatMsg = { from: "them" | "me"; text: string };
export type Spec = { value: string; label: string };

type Base = { frames: number; audio?: string; words: Word[] };
export type Segment =
  | (Base & { kind: "hook"; screen: string })
  | (Base & { kind: "chat"; contact: string; messages: ChatMsg[] })
  | (Base & { kind: "turn"; notice: string })
  | (Base & { kind: "spec"; index: number })
  | (Base & { kind: "cta"; screen: string });

export type VideoProps = {
  product: string; // short product name for on-screen labels
  price?: string;
  images: string[]; // product photos (URLs); cutouts first when available
  clip?: string; // optional product video clip (URL), shown in the "turn" beat
  specs: Spec[];
  segments: Segment[];
};

export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
