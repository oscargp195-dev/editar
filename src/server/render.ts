import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { VideoProps } from "../video/types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let bundled: Promise<string> | null = null;

// Bundling the templates takes a few seconds; do it once per process.
export function getBundle(): Promise<string> {
  bundled ??= bundle({ entryPoint: path.join(root, "src/video/index.ts") }).catch((e) => {
    bundled = null;
    throw e;
  });
  return bundled;
}

const browserExecutable = process.env.REMOTION_BROWSER || null;

export async function renderVideo(props: VideoProps, outPath: string, onProgress: (p: number) => void = () => {}): Promise<void> {
  const serveUrl = await getBundle();
  const inputProps = props as unknown as Record<string, unknown>;
  const composition = await selectComposition({ serveUrl, id: "HudChat", inputProps, browserExecutable });
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 20,
    audioCodec: "aac",
    outputLocation: outPath,
    inputProps,
    browserExecutable,
    concurrency: Math.max(1, Math.min(8, os.cpus().length - 1)),
    timeoutInMilliseconds: 120_000,
    onProgress: ({ progress }) => onProgress(progress),
  });
}
