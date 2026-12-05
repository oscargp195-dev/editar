// Renders the built-in sample (invented product) without Claude or the GPU worker.
// Usage: npm run sample -- [output.mp4]
import fs from "node:fs";
import path from "node:path";
import { renderVideo } from "../src/server/render.js";
import { sampleProps } from "../src/video/sample.js";

const out = path.resolve(process.argv[2] ?? "out/sample.mp4");
fs.mkdirSync(path.dirname(out), { recursive: true });
const buds = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 110"><rect width="120" height="110" fill="#f3f4f6"/><g transform="rotate(-14 38 30)"><rect x="33" y="18" width="10" height="34" rx="5" fill="#e5e7eb"/><ellipse cx="38" cy="18" rx="12" ry="10" fill="#fff"/></g><g transform="rotate(14 82 30)"><rect x="77" y="18" width="10" height="34" rx="5" fill="#e5e7eb"/><ellipse cx="82" cy="18" rx="12" ry="10" fill="#fff"/></g><rect x="12" y="44" width="96" height="58" rx="29" fill="#d9dce2"/><rect x="12" y="44" width="96" height="25" rx="12" fill="#eef0f3"/><circle cx="60" cy="84" r="2.4" fill="#22c55e"/></svg>`;
const img = "data:image/svg+xml;base64," + Buffer.from(buds).toString("base64");
let last = -1;
await renderVideo({ ...sampleProps, images: [img] }, out, (p) => {
  const pct = Math.floor(p * 10) * 10;
  if (pct !== last) console.log(`render ${pct}%`), (last = pct);
});
console.log("wrote", out);
