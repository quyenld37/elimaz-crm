// So khung dùng chung với màn mẫu đã duyệt (Task 716, chủ shop 18/12): mở màn Đơn mẫu (mau-1812.html, Navy vàng) và
// màn Đơn của khung (khung-1812.html?du=mau, cùng 25 đơn) ở 1512, so computed style từng phần (qa/soMau.ts). Lệch một
// thuộc tính là lỗi: thoát 1, ghi rõ chỗ lệch. Kèm cặp ảnh Hiện tại (mẫu) / Đề xuất (khung), deviceScaleFactor 2, PNG,
// để gửi chủ shop. Chạy trên GitHub Actions (workflow do-vo.yml), không chạy trên máy Mac (luật chủ shop).
//
//   node qa/so-mau.ts <thư mục kết quả>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { startDevServer } from "./qaPage.ts";
import {
  DON_MO_TARGETS,
  DON_TARGETS,
  PROPS,
  collect,
  diff,
  textSkipped,
  type Mismatch,
  type Styles,
  type Target,
} from "./soMau.ts";

const out = process.argv[2] ?? "so-mau";
const port = Number(process.env.CRM_QA_PORT ?? "5164");
const W = 1512;
const H = 900;

interface Ca {
  key: string;
  label: string;
  mau: string;
  khung: string;
  targets: Target[];
}

const CA: Ca[] = [
  {
    key: "don-bang",
    label: "Đơn · bảng rộng",
    mau: "mau-1812.html?huong=c&mau=navy&man=don",
    khung: "khung-1812.html?man=don&du=mau",
    targets: DON_TARGETS,
  },
  {
    key: "don-mo",
    label: "Đơn · đang mở một đơn",
    mau: "mau-1812.html?huong=c&mau=navy&man=don&mo=DH2412-00871",
    khung: "khung-1812.html?man=don&du=mau&mo=DH2412-00871",
    targets: DON_MO_TARGETS,
  },
];

async function open(page: Page, base: string, path: string) {
  await page.goto(`${base}/${path}`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.locator("main").waitFor({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(500);
}

/** collect chạy trong trang: gửi mã nguồn của hàm (tự chứa) kèm tham số JSON, như qa/do-vo.ts. */
async function read(page: Page, targets: Target[]): Promise<Styles> {
  const v: unknown = await page.evaluate(
    `(${collect.toString()})(${JSON.stringify(targets)}, ${JSON.stringify(PROPS)})`,
  );
  if (typeof v !== "object" || v === null) throw new Error("collect không trả kết quả");
  return v as Styles;
}

const server = await startDevServer(port);
const browser = await chromium.launch();
const all: (Mismatch & { ca: string })[] = [];
const errors: string[] = [];
const skipped: string[] = [];
try {
  mkdirSync(out, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  });
  await ctx.route("**/*", (r) =>
    r.request().url().startsWith(server.base) ? r.fallback() : r.abort("blockedbyclient"),
  );
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  for (const c of CA) {
    await open(page, server.base, c.mau);
    const a = await read(page, c.targets);
    await page.screenshot({ path: join(out, `${c.key}-1-hien-tai-mau.png`) });
    await open(page, server.base, c.khung);
    const b = await read(page, c.targets);
    await page.screenshot({ path: join(out, `${c.key}-2-de-xuat-khung.png`) });
    for (const m of diff(c.targets, a, b)) all.push({ ...m, ca: c.label });
    for (const l of textSkipped(c.targets, a, b)) skipped.push(`${c.label} · ${l}`);
  }
  await ctx.close();
} finally {
  await browser.close();
  await server.close();
}

const lines = [
  "# So khung với màn mẫu (qa/so-mau.ts)",
  "",
  `${String(CA.length)} ca ở ${String(W)}px, ${String(PROPS.length)} thuộc tính mỗi phần. Lệch: ${String(all.length)}. Lỗi JS: ${String(errors.length)}.`,
  "",
];
if (skipped.length > 0) lines.push(`Bỏ thuộc tính chữ (chữ ẩn ở cả mẫu lẫn khung): ${skipped.join("; ")}.`, "");
if (all.length > 0) {
  lines.push("| Ca | Phần | Thuộc tính | Mẫu | Khung |", "|---|---|---|---|---|");
  for (const m of all) lines.push(`| ${m.ca} | ${m.label} | ${m.prop} | ${m.mau} | ${m.khung} |`);
}
for (const e of errors) lines.push(`- Lỗi JS: ${e}`);
const report = `${lines.join("\n")}\n`;
writeFileSync(join(out, "bao-cao.md"), report);
process.stdout.write(report);
if (process.env.GITHUB_STEP_SUMMARY !== undefined)
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, report, { flag: "a" });
process.exit(all.length > 0 || errors.length > 0 ? 1 : 0);
