import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { HOST, JOBS, PORT, ROOT, getSettings, saveSettings, type Settings } from "./config.js";
import { type Job, deleteJob, getJob, jobDir, loadJobs, log, newJob, saveJob } from "./jobs.js";
import { runJob } from "./pipeline.js";
import { health, voices, tts, wake } from "./worker.js";
import { getBundle } from "./render.js";
import { getLive, liveInput, type LiveInput } from "./live.js";

const app = Fastify({ bodyLimit: 80 * 1024 * 1024, logger: false });

// Optional password on top of Tailscale (set DASHBOARD_PASSWORD in the env file).
const PASS = process.env.DASHBOARD_PASSWORD;
if (PASS) {
  app.addHook("onRequest", async (req, reply) => {
    if (req.url.startsWith("/files/") && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.ip) && !req.headers["x-forwarded-for"]) return; // renderer
    const h = req.headers.authorization ?? "";
    const ok = h.startsWith("Basic ") && Buffer.from(h.slice(6), "base64").toString().split(":").slice(1).join(":") === PASS;
    if (!ok) return reply.header("www-authenticate", 'Basic realm="editar"').code(401).send("Login required");
  });
}

app.register(fastifyStatic, { root: path.join(ROOT, "web"), prefix: "/" });
app.register(fastifyStatic, { root: JOBS, prefix: "/files/", decorateReply: false });

// ---- queue: one job at a time (the render uses every CPU core) ----
const queue: string[] = [];
let running: string | null = null;
function enqueue(id: string) {
  if (!queue.includes(id) && running !== id) queue.push(id);
  void pump();
}
async function pump() {
  if (running) return;
  const id = queue.shift();
  if (!id) return;
  running = id;
  const job = getJob(id);
  try {
    if (job) await runJob(job);
  } finally {
    running = null;
    void pump();
  }
}

// Jobs interrupted by a restart go back in the queue.
for (const j of loadJobs().reverse()) {
  if (!["done", "failed"].includes(j.status)) {
    log(j, "Server restarted: resuming");
    enqueue(j.id);
  }
}

const brief = (j: Job) => ({
  id: j.id, createdAt: j.createdAt, url: j.url, status: j.status, progress: j.progress, error: j.error,
  title: j.script?.product_short ?? j.product?.title ?? j.url ?? "Product", videos: j.videos.length,
  thumb: j.product?.images[0], queued: queue.indexOf(j.id),
});

app.get("/api/jobs", async () => loadJobs().map(brief));
app.get<{ Params: { id: string } }>("/api/jobs/:id", async (req, reply) => {
  const j = getJob(req.params.id);
  return j ? { ...j, queued: queue.indexOf(j.id) } : reply.code(404).send({ error: "Not found" });
});

type ManualBody = { title: string; description?: string; price?: string; images?: { name: string; data: string }[] };
app.post<{ Body: { url?: string; manual?: ManualBody } }>("/api/jobs", async (req, reply) => {
  const { url, manual } = req.body ?? {};
  if (manual) {
    if (!manual.title?.trim() || !manual.images?.length) return reply.code(400).send({ error: "A manual product needs a title and at least one photo." });
    const job = newJob({});
    const dir = jobDir(job.id);
    const images = manual.images.slice(0, 8).map((im, i) => {
      const ext = /png/i.test(im.name) ? "png" : /webp/i.test(im.name) ? "webp" : "jpg";
      const name = `img-${i + 1}.${ext}`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(im.data.replace(/^data:[^,]+,/, ""), "base64"));
      return name;
    });
    job.product = { title: manual.title.trim(), price: manual.price?.trim() || undefined, description: (manual.description ?? "").slice(0, 2500), details: "", images, videos: [] };
    saveJob(job);
    enqueue(job.id);
    return brief(job);
  }
  if (!url || !/^https?:\/\/\S+$/.test(url.trim())) return reply.code(400).send({ error: "Paste a TikTok Shop product link." });
  const job = newJob({ url: url.trim() });
  enqueue(job.id);
  return brief(job);
});

app.post<{ Params: { id: string }; Body: { from?: Job["from"] } }>("/api/jobs/:id/retry", async (req, reply) => {
  const j = getJob(req.params.id);
  if (!j) return reply.code(404).send({ error: "Not found" });
  if (running === j.id) return reply.code(409).send({ error: "This job is running." });
  const from = req.body?.from;
  j.from = from && ["product", "script", "voice", "render"].includes(from) ? from : undefined;
  if (j.from === "product" && j.url) (j.product = undefined), (j.script = undefined);
  j.status = "queued";
  j.progress = 0;
  log(j, `Queued again${j.from ? ` from step "${j.from}"` : ""}`);
  enqueue(j.id);
  return brief(j);
});

app.delete<{ Params: { id: string } }>("/api/jobs/:id", async (req, reply) => {
  if (running === req.params.id) return reply.code(409).send({ error: "This job is running." });
  const i = queue.indexOf(req.params.id);
  if (i >= 0) queue.splice(i, 1);
  deleteJob(req.params.id);
  return { ok: true };
});

// Live browser view: lets the user solve a TikTok captcha or log in from the dashboard.
app.get<{ Params: { id: string } }>("/api/jobs/:id/live.jpg", async (req, reply) => {
  const l = getLive(req.params.id);
  if (!l) return reply.code(404).send({ error: "No live page" });
  const img = await l.page.screenshot({ type: "jpeg", quality: 60 }).catch(() => null);
  if (!img) return reply.code(503).send({ error: "Page busy" });
  return reply.header("cache-control", "no-store").type("image/jpeg").send(img);
});
app.post<{ Params: { id: string }; Body: LiveInput }>("/api/jobs/:id/live", async (req, reply) => {
  const ok = await liveInput(req.params.id, req.body).catch(() => true);
  if (!ok) return reply.code(404).send({ error: "No live page" });
  return { ok: true };
});

app.get("/api/settings", async () => getSettings());
app.put<{ Body: Partial<Settings> }>("/api/settings", async (req) => saveSettings(req.body ?? {}));

app.get("/api/worker/health", async () => health(getSettings()));
app.get("/api/worker/voices", async (_req, reply) => {
  try {
    return await voices(getSettings());
  } catch (e) {
    return reply.code(502).send({ error: (e as Error).message });
  }
});
app.post<{ Body: { voice?: string; text?: string } }>("/api/worker/preview", async (req, reply) => {
  try {
    const s = { ...getSettings(), ...(req.body?.voice !== undefined ? { voice: req.body.voice } : {}) };
    const v = await tts(s, req.body?.text?.slice(0, 300) || "¿Sabes qué es lo mejor de estos auriculares? Que por fin vas a dormir del tirón.");
    return reply.header("content-type", "audio/wav").header("x-voice", v.voice).send(v.wav);
  } catch (e) {
    return reply.code(502).send({ error: (e as Error).message });
  }
});
app.post("/api/worker/wake", async (_req, reply) => {
  try {
    await wake(getSettings());
    return { ok: true };
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

await app.listen({ host: HOST, port: PORT });
console.log(`editar dashboard on http://${HOST}:${PORT}`);
getBundle().then(() => console.log("video templates bundled"), (e) => console.error("bundle failed", e));
