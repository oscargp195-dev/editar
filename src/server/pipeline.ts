import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { SELF_URL, getSettings } from "./config.js";
import { type Job, jobDir, log, saveJob } from "./jobs.js";
import { scrapeProduct } from "./scrape.js";
import { waitForUser } from "./live.js";
import { writeScript } from "./director.js";
import { align, cutout, ensureWorker, tts } from "./worker.js";
import { type Clip, buildProps, mapWords, voiceLines } from "./timeline.js";
import { renderVideo } from "./render.js";

type Extra = { audio?: Record<string, Clip & { key: string }>; cutouts?: string[] };
const ORDER = ["product", "script", "voice", "render"] as const;

export async function runJob(job: Job & Extra): Promise<void> {
  const s = getSettings();
  const dir = jobDir(job.id);
  const say = (m: string) => log(job, m);
  const step = (st: Job["status"]) => {
    job.status = st;
    job.progress = 0;
    saveJob(job);
  };
  const start = ORDER.indexOf(job.from ?? "product");
  job.error = undefined;

  try {
    // 1. Product: scrape the link (manual jobs arrive with product already filled in).
    if (start <= 0 && job.url && !job.product?.images.length) {
      step("product");
      job.product = await scrapeProduct(job.url, dir, say, async (page, solved) => {
        job.live = true;
        saveJob(job);
        try {
          await waitForUser(job.id, page, solved);
        } finally {
          job.live = false;
          saveJob(job);
        }
      });
      saveJob(job);
    }
    if (!job.product) throw new Error("No product data. Add the product by hand.");

    // 2. Script: one Claude call writes every hook and the shared body.
    if (start <= 1 || !job.script) {
      step("script");
      say(`Writing the script with Claude (${s.claudeModel}, effort ${s.claudeEffort})`);
      const r = await writeScript(job.product, { model: s.claudeModel, effort: s.claudeEffort, hooks: s.hooks });
      job.script = r.script;
      job.usage = r.usage;
      job.audio = {}; // new words need new voice clips
      say(`Script ready: ${r.usage.input + r.usage.cacheRead + r.usage.cacheWrite} tokens in, ${r.usage.output} out (${r.usage.model})`);
    }
    const script = job.script!;

    // 3. Voice: one clip per line, cached by text + voice settings.
    step("voice");
    const h = await ensureWorker(s, say);
    if (!h.voicestudio) throw new Error("The GPU worker is up but VoiceStudio is not answering on the AI PC. Open VoiceStudio there.");
    fs.mkdirSync(path.join(dir, "audio"), { recursive: true });
    job.audio ??= {};
    const lines = voiceLines(script);
    for (const [i, [key, text]] of lines.entries()) {
      const hash = crypto.createHash("sha1").update([text, s.voice, s.ttsModel, s.ttsSpeed].join("|")).digest("hex").slice(0, 10);
      const file = `audio/${key}-${hash}.wav`;
      if (job.audio[key]?.file === file && fs.existsSync(path.join(dir, file))) continue;
      const v = await tts(s, text);
      fs.writeFileSync(path.join(dir, file), v.wav);
      let words = mapWords(text, [], v.seconds);
      if (s.useAlign && h.align) {
        try {
          words = mapWords(text, await align(s, v.wav, text), v.seconds);
        } catch (e) {
          say(`Word timing failed for ${key}, using even timing (${(e as Error).message})`);
        }
      }
      job.audio[key] = { key, file, seconds: v.seconds, words };
      job.progress = (i + 1) / lines.length;
      say(`Voice ${key}: ${v.seconds.toFixed(1)} s`);
    }

    // 4. Photos: cut out the product so it sits cleanly on the card.
    let images = job.product.images;
    if (s.useCutout && h.cutout) {
      if (!job.cutouts?.length) {
        step("images");
        job.cutouts = [];
        for (const img of images.slice(0, 4)) {
          try {
            const png = await cutout(s, fs.readFileSync(path.join(dir, img)));
            const name = img.replace(/\.\w+$/, "-cut.png");
            fs.writeFileSync(path.join(dir, name), png);
            job.cutouts.push(name);
          } catch (e) {
            say(`Cutout failed for ${img}: ${(e as Error).message}`);
          }
        }
      }
      if (job.cutouts.length) images = job.cutouts;
    }

    // 5. Render one MP4 per hook.
    step("render");
    fs.mkdirSync(path.join(dir, "videos"), { recursive: true });
    const url = (f: string) => `${SELF_URL}/files/${job.id}/${f.split("/").map(encodeURIComponent).join("/")}`;
    job.videos = [];
    const n = script.hooks.length;
    for (let i = 0; i < n; i++) {
      const props = buildProps({
        script, clips: job.audio, hook: i, images, price: job.product.price, url,
        clip: s.useClip ? job.product.videos[0] : undefined,
      });
      const file = `videos/hook-${i + 1}.mp4`;
      say(`Rendering video ${i + 1} of ${n}`);
      await renderVideo(props, path.join(dir, file), (p) => {
        const next = (i + p) / n;
        if (next - job.progress > 0.02 || p === 1) (job.progress = next), saveJob(job);
      });
      job.videos.push({ hook: i + 1, file, screen: script.hooks[i].screen, voice: script.hooks[i].voice });
      saveJob(job);
    }
    job.from = undefined;
    step("done");
    say("All videos ready");
  } catch (e) {
    job.error = (e as Error).message;
    say(`Failed: ${job.error}`);
    job.status = "failed";
    saveJob(job);
  }
}
