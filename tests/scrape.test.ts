import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupeMedia, harvestJson, uniqTexts } from "../src/server/scrape.js";
import { magicPacket, wavSeconds } from "../src/server/worker.js";

test("harvestJson finds title, text, images and videos in nested page state", () => {
  const state = {
    loaderData: {
      product: {
        product_name: "Auriculares Pro X con ANC",
        desc_detail: JSON.stringify([{ type: "text", text: "Cancelación de ruido de 35 dB y 40 horas de batería con el estuche." }]),
        images: [{ url_list: ["https://p16-oec-va.ibyteimg.com/tos-maliva-i-o3syd03w52-us/abc~tplv-o3syd03w52-resize-webp:800:800.webp"] }],
        video: { play_addr: "https://v16-webapp.tiktok.com/video/tos/useast2a/clip.mp4?x=1" },
        sku_id: "1729384756",
      },
    },
  };
  const h = harvestJson(state);
  assert.deepEqual(h.titles, ["Auriculares Pro X con ANC"]);
  assert.ok(h.texts.some((t) => t.includes("40 horas")));
  assert.equal(h.images.length, 1);
  assert.equal(h.videos.length, 1);
  assert.ok(!h.texts.includes("1729384756"));
});

test("dedupeMedia collapses CDN size variants", () => {
  const a = "https://p16.ibyteimg.com/tos-x/abc~tplv-resize:800:800.webp";
  const b = "https://p16.ibyteimg.com/tos-x/abc~tplv-resize:200:200.webp";
  assert.deepEqual(dedupeMedia([a, b]), [a]);
});

test("uniqTexts drops duplicates and respects the budget", () => {
  assert.equal(uniqTexts(["Hola  mundo", "hola mundo", "otra"], 100), "Hola mundo\notra");
  assert.equal(uniqTexts(["aaaa", "bbbb"], 6), "aaaa");
});

test("wavSeconds reads the header", () => {
  const sr = 24000, n = sr * 2;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  assert.equal(wavSeconds(b), 2);
});

test("magicPacket is 6 x 0xFF then the MAC 16 times", () => {
  const p = magicPacket("aa:bb:cc:dd:ee:ff");
  assert.equal(p.length, 102);
  assert.equal(p.subarray(6, 12).toString("hex"), "aabbccddeeff");
});
