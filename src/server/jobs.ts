import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { JOBS } from "./config.js";
import type { ProductData } from "./scrape.js";
import type { Script } from "./director.js";

export type Step = "queued" | "product" | "script" | "voice" | "images" | "render" | "done" | "failed";
export type Job = {
  id: string;
  createdAt: string;
  url?: string;
  status: Step;
  progress: number; // 0..1 within the current step
  log: string[];
  error?: string;
  live?: boolean; // the scraper is waiting for the user to solve a check in the dashboard
  product?: ProductData;
  script?: Script;
  usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; model: string };
  videos: { hook: number; file: string; screen: string; voice: string }[];
  // When set, the pipeline starts at this step instead of the beginning.
  from?: "product" | "script" | "voice" | "render";
};

const cache = new Map<string, Job>();

export const jobDir = (id: string) => path.join(JOBS, id);

export function saveJob(job: Job): void {
  cache.set(job.id, job);
  fs.mkdirSync(jobDir(job.id), { recursive: true });
  const tmp = path.join(jobDir(job.id), "job.json.tmp");
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  fs.renameSync(tmp, path.join(jobDir(job.id), "job.json"));
}

export function loadJobs(): Job[] {
  for (const id of fs.readdirSync(JOBS)) {
    if (cache.has(id)) continue;
    try {
      cache.set(id, JSON.parse(fs.readFileSync(path.join(JOBS, id, "job.json"), "utf8")));
    } catch {
      /* not a job folder */
    }
  }
  return [...cache.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const getJob = (id: string) => (loadJobs(), cache.get(id));

export function newJob(init: Partial<Job>): Job {
  const id = new Date().toISOString().slice(0, 10).replaceAll("-", "") + "-" + crypto.randomBytes(3).toString("hex");
  const job: Job = { id, createdAt: new Date().toISOString(), status: "queued", progress: 0, log: [], videos: [], ...init };
  saveJob(job);
  return job;
}

export function deleteJob(id: string): void {
  cache.delete(id);
  if (/^[\w-]+$/.test(id)) fs.rmSync(jobDir(id), { recursive: true, force: true });
}

export function log(job: Job, msg: string): void {
  const line = `${new Date().toLocaleTimeString("es-ES", { hour12: false })}  ${msg}`;
  job.log.push(line);
  if (job.log.length > 300) job.log.splice(0, job.log.length - 300);
  console.log(`[${job.id}] ${msg}`);
  saveJob(job);
}
