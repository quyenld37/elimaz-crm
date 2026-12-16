// Chụp mockup HTML trong khung CRM thật (menu, thanh trên của app): mở route ghi ở dòng đầu tệp mockup
// (`<!-- route: /ctv -->`) với API giả hồ sơ "thuong", thay nội dung <main> bằng tệp mockup và nạp mock.css, rồi chụp
// cả trang ở 1512×767 và 390×844. Chỉ là công cụ vẽ mẫu cho chủ shop duyệt, không phải test.
//
//   node qa/mockup-shot.ts <thư mục src của mockup> <thư mục ảnh> [tên tệp không đuôi …]
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Route } from "@playwright/test";
import { createServer } from "vite";
import { QA_HOST, fakeResponse, loadSpec } from "./fakeApi.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const [srcDir, outDir, ...only] = process.argv.slice(2);
if (srcDir === undefined || outDir === undefined) {
  process.stderr.write("node qa/mockup-shot.ts <src> <out> [tên …]\n");
  process.exit(2);
}
const css = readFileSync(join(srcDir, "mock.css"), "utf8");
const files = readdirSync(srcDir)
  .filter((f) => f.endsWith(".html") && (only.length === 0 || only.includes(basename(f, ".html"))))
  .sort();
const spec = loadSpec(here("../../openapi/openapi.yaml"));
const port = Number(process.env.CRM_QA_PORT ?? "5151");
const server = await createServer({
  configFile: here("../vite.config.ts"),
  root: here(".."),
  logLevel: "error",
  server: { port, strictPort: true, host: "127.0.0.1" },
});
await server.listen();
const base = `http://127.0.0.1:${String(port)}`;
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  await context.route("**/*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) await route.fallback();
    else if (url.hostname === QA_HOST) await route.fulfill({ status: 404 });
    else await route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  await page.route(
    (u) => /^\/(api|health)\//u.test(u.pathname),
    async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === "/api/v1/stream") return;
      const r = fakeResponse(spec, req.method(), url.pathname, "thuong");
      await route.fulfill({
        status: r.status,
        contentType: "application/json",
        body: r.body === null && r.status === 204 ? "" : JSON.stringify(r.body),
      });
    },
  );
  mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    const html = readFileSync(join(srcDir, f), "utf8");
    const route = /<!-- route: (\S+) -->/u.exec(html)?.[1] ?? "/";
    for (const [w, h] of [
      [1512, 767],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      // Không chờ "networkidle": app có kết nối giữ mở nên mỗi trang mất cả phút; chỉ cần khung (menu, thanh trên).
      await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.locator("main.main").waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1200);
      await page.evaluate(
        ([body, style]) => {
          const main = document.querySelector("main.main");
          if (main === null) throw new Error("không thấy main.main");
          const s = document.createElement("style");
          s.textContent = style;
          document.head.append(s);
          main.innerHTML = body;
          window.scrollTo(0, 0);
        },
        [html, css] as const,
      );
      await page.waitForTimeout(150);
      // Chụp bằng khung cao đúng bằng trang (không fullPage) để menu trái, thanh dưới điện thoại nằm đúng chỗ.
      const full = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: w, height: Math.max(h, full) });
      await page.waitForTimeout(150);
      const out = resolve(outDir, `${basename(f, ".html")}-${String(w)}.png`);
      await page.screenshot({ path: out });
      process.stdout.write(`${out}\n`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
