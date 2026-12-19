// Mở console trên Vite dev với API giả (qa/fakeApi.ts) trong Chromium, chặn mọi đường ra ngoài: phần chung của các
// công cụ chụp ảnh (qa/shot.ts, qa/mockup-shot.ts; qa/mau1812-shot.ts dùng startDevServer). Không dùng cổng 4175, 4176, 4180, 4181.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type Route } from "@playwright/test";
import { createServer } from "vite";
import { QA_HOST, loadSpec, routeFakeApi } from "./fakeApi.ts";
import type { ProfileName } from "./hardData.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export interface QaPage {
  base: string;
  page: Page;
  close: () => Promise<void>;
}

/** Chạy Vite dev của console trên cổng cho trước (chặn các cổng dành cho việc khác). */
export async function startDevServer(port: number): Promise<{ base: string; close: () => Promise<void> }> {
  if ([4175, 4176, 4180, 4181].includes(port)) throw new Error(`cổng ${String(port)} dành cho việc khác`);
  const server = await createServer({
    configFile: here("../vite.config.ts"),
    root: here(".."),
    logLevel: "error",
    server: { port, strictPort: true, host: "127.0.0.1" },
  });
  await server.listen();
  return { base: `http://127.0.0.1:${String(port)}`, close: () => server.close() };
}

export async function openQaPage(port: number, profile: ProfileName): Promise<QaPage> {
  const spec = loadSpec(here("../../openapi/openapi.yaml"));
  const server = await startDevServer(port);
  const base = server.base;
  const browser = await chromium.launch();
  // Ảnh gửi chủ shop xem trên màn Retina: mức nét 2 (chủ shop 19/12: "ảnh chụp sao ko thấy nét gì hết cả").
  const context = await browser.newContext({ deviceScaleFactor: 2 });
  await context.route("**/*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) await route.fallback();
    else if (url.hostname === QA_HOST) await route.fulfill({ status: 404 });
    else await route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  await routeFakeApi(page, spec, profile);
  return {
    base,
    page,
    close: async () => {
      await browser.close();
      await server.close();
    },
  };
}

/** Báo cáo của công cụ soát chạy trên GitHub: ghi <thư mục>/bao-cao.md, in ra màn, thêm vào tóm tắt của job. */
export function writeReport(dir: string, report: string): void {
  writeFileSync(join(dir, "bao-cao.md"), report);
  process.stdout.write(`\n${report}\n`);
  if (process.env.GITHUB_STEP_SUMMARY !== undefined)
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, report, { flag: "a" });
}

/** Ảnh cả trang nét (mức 2, PNG không nén) cắt thành từng đoạn cao `slice` px: `<tên>-full.png` khi một đoạn,
 *  `<tên>-full-1.png`, `-2`… khi dài hơn. Trang phải đang mở ở khung nhìn cao bằng cả trang.
 *  shortcut: khung nhìn quá 8.000 px (16.000 px ảnh) thì Chromium không chụp được, khi có màn dài vậy thì cuộn từng đoạn. */
export async function fullShots(page: Page, base: string, full: number, slice = 1600): Promise<void> {
  const width = page.viewportSize()?.width ?? 1512;
  const n = Math.ceil(full / slice);
  for (let k = 0; k < n; k++) {
    const y = k * slice;
    await page.screenshot({
      path: n === 1 ? `${base}-full.png` : `${base}-full-${String(k + 1)}.png`,
      type: "png",
      clip: { x: 0, y, width, height: Math.min(slice, full - y) },
    });
  }
}
