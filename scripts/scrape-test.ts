// Scrape one product link and print what was found, without Claude or the GPU.
//   npx tsx scripts/scrape-test.ts <tiktok link>
// Files (images, screenshot.png, page.html) go to out/scrape-test/.
import fs from "node:fs";
import path from "node:path";
import { scrapeProduct } from "../src/server/scrape";

const url = process.argv[2];
if (!url) {
  console.error("Usage: npx tsx scripts/scrape-test.ts <link>");
  process.exit(1);
}
const dir = path.resolve("out/scrape-test");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
process.env.SCRAPE_DEBUG = "1";
try {
  const p = await scrapeProduct(url, dir, (m) => console.log("·", m));
  console.log(JSON.stringify({ ...p, description: p.description.slice(0, 600), details: p.details.slice(0, 600) }, null, 2));
} catch (e) {
  console.error("FAILED:", (e as Error).message);
}
console.log("Debug files in", dir);
