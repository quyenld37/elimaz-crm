// Chụp trang mẫu kiểu dáng 18/12 (Task 715): mau-1812.html, bố cục C màu Navy, ở 1512×767 và 390×844, và quay video
// luồng "danh sách – chi tiết trong một trang" (bấm dòng, ↑ ↓, Esc, sửa hàng loạt). Ảnh "vp" đúng khung màn hình;
// ảnh "full" cả trang. Chạy trên GitHub Actions (workflow mau-giao-dien.yml), không chạy trên máy Mac (luật chủ shop).
// Không phải test.
//
//   node qa/mau1812-shot.ts <thư mục ảnh>
import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { startDevServer } from "./qaPage.ts";

const out = process.argv[2] ?? "anh-mau";
const port = Number(process.env.CRM_QA_PORT ?? "5161");

// Mỗi ảnh: tên → tham số thêm sau huong=c&mau=navy&tt=thuong.
const SHOTS: Record<string, string> = {
  "don-bang": "man=don",
  "don-mo": "man=don&mo",
  "sp-bang": "man=sp",
  "sp-hangloat": "man=sp&hl",
  "sp-mo": "man=sp&mo",
  "khach-bang": "man=khach",
  "khach-mo": "man=khach&mo",
  chat: "man=chat",
};
const SIZES = [
  [1512, 767],
  [390, 844],
] as const;

const server = await startDevServer(port);
const { base } = server;
const url = (q: string) => `${base}/mau-1812.html?huong=c&mau=navy&tt=thuong&${q}`;

async function open(page: Page, q: string) {
  await page.route("**/*", (r) => (r.request().url().startsWith(base) ? r.fallback() : r.abort("blockedbyclient")));
  await page.goto(url(q), { waitUntil: "networkidle", timeout: 120_000 });
  await page.locator("main").waitFor({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(400);
}

// Video không ghi con trỏ chuột: vẽ một chấm theo chuột và vòng sáng khi bấm, để người xem thấy bấm vào đâu.
const CURSOR = `addEventListener("DOMContentLoaded", () => {
  const d = document.createElement("div");
  d.style.cssText = "position:fixed;z-index:99999;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(245,197,66,.55);border:2px solid #132a63;pointer-events:none;transition:transform .15s;left:-50px;top:-50px";
  document.body.append(d);
  addEventListener("mousemove", (e) => { d.style.left = e.clientX + "px"; d.style.top = e.clientY + "px"; }, true);
  addEventListener("mousedown", () => { d.style.transform = "scale(.6)"; }, true);
  addEventListener("mouseup", () => { d.style.transform = ""; }, true);
});`;

async function video(
  browser: Browser,
  name: string,
  w: number,
  h: number,
  q: string,
  flow: (p: Page) => Promise<void>,
) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    recordVideo: { dir: out, size: { width: w, height: h } },
    ...(w < 768 ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
  });
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  await open(page, q);
  await page.mouse.move(w / 2, h / 2);
  await flow(page);
  await page.waitForTimeout(1200);
  const v = page.video();
  await ctx.close();
  if (v !== null) renameSync(await v.path(), join(out, `${name}.webm`));
  process.stdout.write(`${name}.webm\n`);
}

/** Đưa chuột từ từ tới phần tử rồi bấm (cho người xem kịp nhìn). */
async function tap(page: Page, sel: string, nth = 0, wait = 1100) {
  const el = page.locator(sel).nth(nth);
  const box = await el.boundingBox();
  if (box === null) throw new Error(`không thấy ${sel} #${String(nth)}`);
  await page.mouse.move(box.x + Math.min(box.width / 2, 160), box.y + box.height / 2, { steps: 25 });
  await page.waitForTimeout(250);
  await el.click({ position: { x: Math.min(box.width / 2, 160), y: box.height / 2 } });
  await page.waitForTimeout(wait);
}

async function key(page: Page, k: string, wait = 800) {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
}

type Step = ["tap", string, number, number] | ["key", string, number];

const browser = await chromium.launch();
try {
  mkdirSync(out, { recursive: true });
  for (const [name, q] of Object.entries(SHOTS))
    for (const [w, h] of SIZES) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      await open(page, q);
      const shot = `c-navy-${name}-${String(w)}`;
      await page.screenshot({ path: join(out, `${shot}-vp.png`), type: "png" });
      const full = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.close();
      const fp = await browser.newPage({ viewport: { width: w, height: Math.max(h, full) }, deviceScaleFactor: 1 });
      await open(fp, q);
      await fp.screenshot({ path: join(out, `${shot}-full.jpg`), type: "jpeg", quality: 88 });
      await fp.close();
      process.stdout.write(`${shot}\n`);
    }

  // Mỗi bước: bấm (bộ chọn, thứ tự, chờ ms) hoặc phím (tên phím, chờ ms).
  const FLOWS: [string, number, number, string, Step[]][] = [
    [
      "video-sp-1512",
      1512,
      767,
      "man=sp",
      [
        ["tap", "tr[data-row]", 1, 1500], // bấm một sản phẩm: bảng thu trái, form mở
        ["key", "ArrowDown", 800],
        ["key", "ArrowDown", 1200],
        ["tap", "section [data-row]", 6, 1400], // đổi sản phẩm ngay ở cột trái
        ["key", "Escape", 1400], // về bảng rộng
        ["tap", "button:has-text('Sửa hàng loạt')", 0, 2200],
        ["tap", "button:has-text('Hủy')", 0, 900],
      ],
    ],
    [
      "video-don-1512",
      1512,
      767,
      "man=don",
      [
        ["tap", "tr[data-row]", 0, 1500],
        ["key", "ArrowDown", 800],
        ["key", "ArrowDown", 1100],
        ["tap", "button[aria-label='Về bảng']", 0, 1200],
      ],
    ],
    [
      "video-sp-390",
      390,
      844,
      "man=sp",
      [
        ["tap", "[data-row]:visible", 1, 1500],
        ["tap", "button[aria-label='Dòng sau']", 0, 1200],
        ["tap", "button[aria-label='Về bảng']", 0, 1200],
      ],
    ],
  ];
  for (const [name, w, h, q, steps] of FLOWS)
    await video(browser, name, w, h, q, async (p) => {
      await p.waitForTimeout(1000);
      for (const st of steps) {
        if (st[0] === "tap") await tap(p, st[1], st[2], st[3]);
        else await key(p, st[1], st[2]);
      }
    });
} finally {
  await browser.close();
  await server.close();
}
