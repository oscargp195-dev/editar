import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { DATA } from "./config";

export type ProductData = {
  sourceUrl?: string;
  title: string;
  price?: string;
  description: string; // seller's description, trimmed
  details: string; // other useful page text (specs, bullet points), trimmed
  images: string[]; // file names inside the job folder
  videos: string[];
};

export class ScrapeError extends Error {}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const IMG_RE = /^https?:\/\/[^\s"']+?\.(?:jpe?g|png|webp)(?:[~?][^\s"']*)?$|^https?:\/\/[^\s"']*(?:tos-|ibyteimg|tiktokcdn)[^\s"']*~tplv[^\s"']*$/i;
const VID_RE = /^https?:\/\/[^\s"']+?(?:\.mp4|mime_type=video_mp4|\/video\/tos\/)[^\s"']*$/i;
const TEXT_KEY = /desc|detail|title|name|spec|feature|highlight|selling|attribute|property|value|^text$|content/i;

export type Harvest = { titles: string[]; texts: string[]; images: string[]; videos: string[] };

// Walk embedded page JSON (TikTok ships the product as one big state object) and
// pick out product text, image URLs and video URLs without knowing the exact schema.
export function harvestJson(root: unknown, out: Harvest = { titles: [], texts: [], images: [], videos: [] }): Harvest {
  const seen = new Set<unknown>();
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 40 || v == null) return;
    if (typeof v === "string") {
      const s = v.trim();
      if (IMG_RE.test(s)) out.images.push(s);
      else if (VID_RE.test(s)) out.videos.push(s);
      else if (/^[[{]/.test(s) && s.length > 20 && /desc|text/i.test(key)) {
        try {
          walk(JSON.parse(s), key, depth + 1); // descriptions are often JSON inside a string
        } catch {
          /* plain text */
        }
      } else if (!/^https?:|^[\w-]+$/.test(s) && TEXT_KEY.test(key)) {
        if (/^(product_?name|title)$/i.test(key) && s.length >= 6 && s.length < 300) out.titles.push(s);
        else if (s.length >= 3) out.texts.push(s);
      }
      return;
    }
    if (typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) v.forEach((x) => walk(x, key, depth + 1));
    else for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(root, "", 0);
  return out;
}

// TikTok CDN serves one photo under many size/format variants: keep the first of each.
export function dedupeMedia(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    const k = u.split("?")[0].split("~")[0];
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(u);
  }
  return out;
}

export function uniqTexts(texts: string[], max: number): string {
  const seen = new Set<string>();
  const out: string[] = [];
  let n = 0;
  for (const t of texts) {
    const k = t.toLowerCase().replace(/\s+/g, " ").trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (n + k.length > max) break;
    out.push(t.replace(/\s+/g, " ").trim());
    n += k.length + 1;
  }
  return out.join("\n");
}

type PageInfo = {
  jsonld: unknown[];
  og: Record<string, string>;
  h1: string;
  text: string;
  scripts: string[];
  domImages: string[];
  domVideos: string[];
  blocked: boolean;
};

// live: called when TikTok blocks the page (captcha or login wall), so the user can fix it
// by hand from the dashboard; it resolves once they're done.
export type LiveHook = (page: Page, solved: () => Promise<boolean>) => Promise<void>;

export async function scrapeProduct(url: string, dir: string, say: (m: string) => void, live?: LiveHook): Promise<ProductData> {
  // A persistent profile keeps TikTok's cookies between runs (fewer captchas), and the full
  // Chromium build in new-headless mode looks like a normal browser, unlike the headless shell.
  fs.mkdirSync(PROFILE, { recursive: true });
  for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) fs.rmSync(path.join(PROFILE, f), { force: true });
  const exe = process.env.SCRAPER_BROWSER || undefined;
  const ctx: BrowserContext = await chromium.launchPersistentContext(PROFILE, {
    headless: true,
    channel: exe ? undefined : "chromium",
    executablePath: exe,
    args: ["--disable-blink-features=AutomationControlled"],
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    userAgent: UA,
    viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: { "accept-language": "es-ES,es;q=0.9" },
  });
  await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => undefined }));
  fs.mkdirSync(dir, { recursive: true });
  try {
    const page: Page = ctx.pages()[0] ?? (await ctx.newPage());
    const netImages: string[] = [];
    const netVideos: string[] = [];
    page.on("response", (r) => {
      const ct = r.headers()["content-type"] ?? "";
      if (/^image\/(jpeg|png|webp)/.test(ct) && /tiktokcdn|ibyteimg|tos-/.test(r.url())) netImages.push(r.url());
      if (/^video\/mp4/.test(ct)) netVideos.push(r.url());
    });
    say("Opening the product page");
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForTimeout(4000);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(700);
    }
    say(`Landed on ${page.url().slice(0, 120)}`);
    const snap = async () => {
      await page.screenshot({ path: path.join(dir, "page.png") }).catch(() => {});
      if (process.env.SCRAPE_DEBUG) fs.writeFileSync(path.join(dir, "page.html"), await page.content());
    };
    await snap();
    let info = await readPage(page);
    if (info.blocked && !info.og["og:title"] && !info.jsonld.length) {
      say("TikTok showed a security check; waiting and retrying once");
      await page.waitForTimeout(8000);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      await page.waitForTimeout(5000);
      await snap();
      info = await readPage(page);
    }

    let found = extract(info);
    if ((info.blocked || !found.title || !found.h.images.length) && live) {
      say("TikTok needs you: open this product in the dashboard and solve the check (or log in), then tap Done");
      await live(page, async () => {
        const i = await readPage(page);
        return !i.blocked && !!extract(i).ld;
      });
      say("Continuing after your check");
      await page.waitForTimeout(2500);
      await snap();
      info = await readPage(page);
      found = extract(info);
    }
    const { h, ld, title } = found;
    if (info.blocked && !ld && !h.images.length)
      throw new ScrapeError("TikTok showed a security check (captcha). See page.png in this job's files. Try again in a while, or add the product by hand.");
    if (!title) throw new ScrapeError(`Could not read a product on ${page.url().slice(0, 80)}. Check that the link opens a product (not a video), or add the product by hand.`);
    const priceMatch = info.text.match(/\d{1,4}(?:[.,]\d{2})?\s?€|€\s?\d{1,4}(?:[.,]\d{2})?/);
    const price = ld?.offers?.price ? `${String(ld.offers.price).replace(".", ",")} €` : priceMatch?.[0];
    const description = uniqTexts([String(ld?.description ?? ""), info.og["og:description"] ?? "", ...h.texts.filter((t) => t.length > 60)], 2500);
    const details = uniqTexts([...h.texts.filter((t) => t.length <= 60), info.text], 3000);

    const imgUrls = dedupeMedia([...[ld?.image ?? []].flat().map(String), info.og["og:image"] ?? "", ...h.images, ...info.domImages, ...netImages].filter((u) => /^https?:/.test(u)));
    const vidUrls = dedupeMedia([...h.videos, ...info.domVideos, ...netVideos]);
    say(`Found "${title.slice(0, 60)}", ${imgUrls.length} images, ${vidUrls.length} videos`);
    return await download(ctx, url, dir, { title, price, description, details }, imgUrls, vidUrls);
  } finally {
    await ctx.close();
  }
}

const PROFILE = path.join(DATA, "browser-profile");

function extract(info: PageInfo) {
  const h = { titles: [], texts: [], images: [], videos: [] } as Harvest;
  for (const s of info.scripts) {
    try {
      harvestJson(JSON.parse(s), h);
    } catch {}
  }
  const ld = info.jsonld.flatMap((x) => (Array.isArray(x) ? x : [x])).find((x: any) => /product/i.test(String(x?.["@type"]))) as any;
  const title = String(ld?.name || h.titles[0] || info.og["og:title"] || info.h1 || "").trim();
  return { h, ld, title };
}

function readPage(page: Page): Promise<PageInfo> {
  return page.evaluate(() => {
      const meta: Record<string, string> = {};
      document.querySelectorAll("meta[property^='og:'],meta[name^='og:']").forEach((m) => {
        meta[(m.getAttribute("property") ?? m.getAttribute("name"))!] = m.getAttribute("content") ?? "";
      });
      const jsonld: unknown[] = [];
      document.querySelectorAll("script[type='application/ld+json']").forEach((s) => {
        try {
          jsonld.push(JSON.parse(s.textContent ?? ""));
        } catch {}
      });
      const scripts: string[] = [];
      document.querySelectorAll("script[type='application/json'],script#__UNIVERSAL_DATA_FOR_REHYDRATION__,script#__MODERN_ROUTER_DATA__,script#SIGI_STATE").forEach((s) => {
        const t = s.textContent ?? "";
        if (t.length > 50 && t.length < 8_000_000) scripts.push(t);
      });
      const domImages = Array.from(document.images)
        .filter((i) => i.naturalWidth >= 300 && i.naturalHeight >= 300)
        .map((i) => i.currentSrc || i.src);
      const domVideos = Array.from(document.querySelectorAll("video, video source"))
        .map((v) => (v as HTMLVideoElement).currentSrc || (v as HTMLVideoElement).src)
        .filter((s) => /^https?:/.test(s));
      const body = document.body?.innerText ?? "";
      return {
        jsonld, og: meta, h1: document.querySelector("h1")?.textContent?.trim() ?? "", text: body.slice(0, 8000), scripts, domImages, domVideos,
        blocked: Array.from(document.querySelectorAll("#captcha-verify-container, .captcha_verify_container, [id*='captcha'], [class*='captcha']")).some((e) => (e as HTMLElement).offsetWidth > 100 && (e as HTMLElement).offsetHeight > 100) || /verify to continue|security check/i.test(body.slice(0, 600)),
      };
    });
}

async function download(
  ctx: BrowserContext, url: string, dir: string,
  text: { title: string; price?: string; description: string; details: string },
  imgUrls: string[], vidUrls: string[],
): Promise<ProductData> {
    const images: string[] = [];
    for (const u of imgUrls) {
      if (images.length >= 8) break;
      try {
        const r = await ctx.request.get(u, { headers: { referer: url }, timeout: 20_000 });
        const buf = await r.body();
        const ct = r.headers()["content-type"] ?? "";
        if (!r.ok() || buf.length < 12_000 || !/image\/(jpeg|png|webp)/.test(ct)) continue;
        const name = `img-${images.length + 1}.${ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg"}`;
        fs.writeFileSync(path.join(dir, name), buf);
        images.push(name);
      } catch {}
    }
    const videos: string[] = [];
    for (const u of vidUrls.slice(0, 3)) {
      try {
        const r = await ctx.request.get(u, { headers: { referer: url }, timeout: 60_000 });
        const buf = await r.body();
        if (!r.ok() || buf.length < 50_000 || buf.length > 80_000_000) continue;
        const name = `clip-${videos.length + 1}.mp4`;
        fs.writeFileSync(path.join(dir, name), buf);
        videos.push(name);
        break;
      } catch {}
    }
    if (!images.length) throw new ScrapeError("The page opened but no product photos could be downloaded. Add the product by hand.");
    return { sourceUrl: url, ...text, images, videos };
}
