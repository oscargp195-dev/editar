import type { Page } from "playwright";

// A scraper page the user can see and drive from the dashboard, e.g. to solve a
// TikTok captcha or log in. One per job; it ends when the user taps "Done",
// the page fixes itself, or after 10 minutes.
type Clip = { x: number; y: number; width: number; height: number };
type Live = { page: Page; done: boolean; clip?: Clip };
const sessions = new Map<string, Live>();

export const getLive = (id: string) => sessions.get(id);

// Screenshot for the dashboard. When a captcha box is on screen, zoom in on it so the
// slider is big enough to drag on a phone; input coordinates follow the same crop.
export async function liveShot(id: string): Promise<Buffer | null> {
  const s = sessions.get(id);
  if (!s) return null;
  const box = await s.page
    .evaluate(() => {
      const els = Array.from(document.querySelectorAll("#captcha-verify-container, .captcha_verify_container, [id*='captcha'], [class*='captcha']")) as HTMLElement[];
      const r = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 200 && r.height > 150).sort((a, b) => a.width * a.height - b.width * b.height)[0];
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    })
    .catch(() => null);
  const vp = s.page.viewportSize() ?? { width: 1280, height: 900 };
  if (box) {
    const pad = 16;
    const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
    s.clip = { x, y, width: Math.min(vp.width - x, box.width + pad * 2), height: Math.min(vp.height - y, box.height + pad * 2) };
  } else s.clip = undefined;
  return s.page.screenshot({ type: "jpeg", quality: 70, clip: s.clip }).catch(() => null);
}

export async function waitForUser(id: string, page: Page, solved: () => Promise<boolean>, minutes = 10): Promise<void> {
  const s: Live = { page, done: false };
  sessions.set(id, s);
  const end = Date.now() + minutes * 60_000;
  try {
    while (!s.done && Date.now() < end && !page.isClosed()) {
      await new Promise((r) => setTimeout(r, 2000));
      if (await solved().catch(() => false)) break;
    }
  } finally {
    sessions.delete(id);
  }
}

export type LiveInput =
  | { type: "down" | "move" | "up" | "click"; x: number; y: number }
  | { type: "scroll"; dy: number }
  | { type: "text"; text: string }
  | { type: "key"; key: string }
  | { type: "back" | "done" };

const KEYS = new Set(["Enter", "Backspace", "Tab", "Escape"]);

export async function liveInput(id: string, i: LiveInput): Promise<boolean> {
  const s = sessions.get(id);
  if (!s) return false;
  const p = s.page;
  const vp = p.viewportSize() ?? { width: 1280, height: 900 };
  const c = s.clip ?? { x: 0, y: 0, width: vp.width, height: vp.height };
  const at = (x: number, y: number) => [c.x + Math.max(0, Math.min(1, x)) * c.width, c.y + Math.max(0, Math.min(1, y)) * c.height] as const;
  switch (i.type) {
    case "down": await p.mouse.move(...at(i.x, i.y)); await p.mouse.down(); break;
    case "move": await p.mouse.move(...at(i.x, i.y), { steps: 3 }); break;
    case "up": await p.mouse.move(...at(i.x, i.y)); await p.mouse.up(); break;
    case "click": await p.mouse.click(...at(i.x, i.y)); break;
    case "scroll": await p.mouse.wheel(0, Math.max(-2000, Math.min(2000, i.dy))); break;
    case "text": await p.keyboard.type(String(i.text).slice(0, 200), { delay: 40 }); break;
    case "key": if (KEYS.has(i.key)) await p.keyboard.press(i.key); break;
    case "back": await p.goBack().catch(() => {}); break;
    case "done": s.done = true; break;
  }
  return true;
}
