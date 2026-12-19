// Chụp trang khung dùng chung (Task 716) cho chủ shop duyệt: khung-1812.html ở 1512×767 và 390×844 (ảnh "vp" đúng
// khung màn hình, ảnh "full" cả trang), thêm 1280×800, 1024×768, 768×1024 cho các màn chính (màn nhỏ phải đẹp). Cùng danh sách ca với
// máy dò vỡ (qa/khungCases.ts). Chạy trên GitHub Actions (workflow mau-giao-dien.yml), không chạy trên máy Mac. Không
// phải test.
//
//   node qa/khung1812-shot.ts <thư mục ảnh>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { CASES, openCase } from "./khungCases.ts";
import { startDevServer } from "./qaPage.ts";

const out = process.argv[2] ?? "anh-khung";
const port = Number(process.env.CRM_QA_PORT ?? "5163");
/** Màn chính chụp thêm ở 1280, 1024, 768 (chủ shop 18/12: màn nhỏ hơn có đẹp, có vỡ không). */
const AT_SMALL = new Set([
  "don-bang",
  "don-mo",
  "lendon",
  "tong",
  "manh",
  "kho",
  "kho-cuon",
  "form-sua",
  "form-loi",
  "form-gia",
  "don-ketqua",
]);
const HEIGHT: Record<number, number> = { 390: 844, 768: 1024, 1024: 768, 1280: 800, 1512: 767 };

const server = await startDevServer(port);
const browser = await chromium.launch();
try {
  mkdirSync(out, { recursive: true });
  for (const [name, c] of Object.entries(CASES)) {
    for (const width of [1512, 1280, 1024, 768, 390]) {
      // Ảnh mẫu Task 719 (don719-*): 1512, 1280, 390 cho mọi ca (kế hoạch bước 4, vòng V2).
      const mau = name.startsWith("don719-");
      if (mau ? [1024, 768].includes(width) : [1280, 1024, 768].includes(width) && !AT_SMALL.has(name)) continue;
      const phone = width < 768;
      const height = HEIGHT[width] ?? 800;
      const opts = { reducedMotion: "reduce" as const, ...(phone ? { hasTouch: true, isMobile: true } : {}) };
      const shot = `khung-${name}-${String(width)}`;
      const vp = await browser.newContext({ ...opts, viewport: { width, height }, deviceScaleFactor: 2 });
      const page = await vp.newPage();
      await openCase(page, server.base, c);
      await page.screenshot({ path: join(out, `${shot}-vp.png`) });
      // Máy tính cuộn trong khung nội dung: chiều cao cả trang = đầu khung + chiều cao nội dung của khung đó.
      const full = await page.evaluate(() => {
        const main = document.querySelector("main");
        const inner = main === null ? 0 : main.getBoundingClientRect().top + main.scrollHeight;
        return Math.ceil(Math.max(document.documentElement.scrollHeight, inner));
      });
      await vp.close();
      if (full > height + 40) {
        const fp = await browser.newContext({ ...opts, viewport: { width, height: full }, deviceScaleFactor: 1 });
        const p2 = await fp.newPage();
        await openCase(p2, server.base, c);
        await p2.screenshot({ path: join(out, `${shot}-full.jpg`), type: "jpeg", quality: 88 });
        await fp.close();
      }
      process.stdout.write(`${shot}\n`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
