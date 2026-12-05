import type { VideoProps, Word } from "./types";
import { FPS } from "./types";

// Spread words evenly over a duration: used for previews and when no aligner is available.
export function evenWords(text: string, seconds: number): Word[] {
  const parts = text.split(/\s+/).filter(Boolean);
  const total = parts.reduce((n, w) => n + w.length + 1, 0);
  let t = 0.1;
  const usable = Math.max(0.5, seconds - 0.2);
  return parts.map((w) => {
    const d = ((w.length + 1) / total) * usable;
    const word = { text: w, start: t, end: t + d };
    t += d;
    return word;
  });
}

const seg = (sec: number) => Math.round(sec * FPS);

// Sample props for Remotion Studio and the sample render (invented product).
export const sampleProps: VideoProps = {
  product: "Auriculares Pro X",
  price: "49,99 €",
  images: [],
  specs: [
    { value: "−35 dB", label: "de ruido fuera, al instante" },
    { value: "40 h", label: "de batería con el estuche" },
    { value: "IPX5", label: "aguantan sudor y lluvia" },
  ],
  segments: [
    { kind: "hook", frames: seg(3), screen: "Mi vecino casi me cuesta el trabajo", words: evenWords("Mi vecino de arriba casi me cuesta el trabajo.", 3) },
    {
      kind: "chat", frames: seg(7), contact: "Mamá",
      messages: [
        { from: "them", text: "¿Sigues sin dormir por el vecino?" },
        { from: "me", text: "Ya ni con tapones…" },
        { from: "them", text: "Te he pedido una cosa. Llega mañana." },
      ],
      words: evenWords("Tres semanas durmiendo cuatro horas. Hasta que mi madre me mandó esto.", 7),
    },
    { kind: "turn", frames: seg(3), notice: "Paquete entregado", words: evenWords("Y esa noche, por fin, silencio.", 3) },
    { kind: "spec", frames: seg(3), index: 0, words: evenWords("El taladro de las ocho desaparece.", 3) },
    { kind: "spec", frames: seg(3), index: 1, words: evenWords("Cuarenta horas de batería.", 3) },
    { kind: "spec", frames: seg(3), index: 2, words: evenWords("Y puedes entrenar con ellos.", 3) },
    { kind: "cta", frames: seg(3.5), screen: "Toca el carrito", words: evenWords("Están rebajados en el carrito de abajo.", 3.5) },
  ],
};
