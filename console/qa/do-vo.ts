// Máy dò vỡ giao diện mới (Task 716; chủ shop OK 18/12, bước 3 của docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md):
// mở từng màn × từng trạng thái của trang khung (khung-1812.html, dữ liệu giả khó) trong Chromium rồi soát bằng
// qa/audit.ts. Máy tính bảng 768, 1024 và máy tính 1280, 1512, 1920 kiểm kỹ (768, 1024 thêm theo chủ shop 18/12): cuộn ngang, tràn mép, chữ tràn, chữ bị cắt ngoài chỗ cố ý "…"
// (data-cat-chu), chữ bị bóp, chữ đè chữ, nút bị che. Điện thoại 390 chỉ kiểm cuộn ngang, tràn mép, chữ đè chữ (lỗi khác
// ở 390 ghi "soát", không làm đỏ). Có lỗi: thoát 1, ghi báo cáo và ảnh khoanh đỏ chỗ vỡ. Chạy trên GitHub Actions
// (workflow do-vo.yml), không chạy trên máy Mac (luật chủ shop). Chỉ đo "vỡ", không đo "xấu".
//
//   node qa/do-vo.ts <thư mục kết quả>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { auditDom, type AuditOptions, type AuditTokens, type Finding, type FindingKind } from "./audit.ts";
import { CASES, openCase } from "./khungCases.ts";
import { startDevServer } from "./qaPage.ts";

const out = process.argv[2] ?? "do-vo";
const port = Number(process.env.CRM_QA_PORT ?? "5162");

const DESKTOP: readonly number[] = [768, 1024, 1280, 1512, 1920];
const HEIGHT: Record<number, number> = { 390: 844, 768: 1024, 1024: 768, 1280: 800, 1512: 767, 1920: 1080 };
const DESKTOP_KINDS: readonly FindingKind[] = [
  "cuon-ngang",
  "tran-mep",
  "tran-chu",
  "cat-chu",
  "cat-chu-an",
  "bop-chu",
  "de-chu",
  "che",
];
const PHONE_KINDS: readonly FindingKind[] = ["cuon-ngang", "tran-mep", "de-chu"];
/** Luật về nhãn, chữ gợi ý, token: không thuộc "vỡ", để lô khóa (bước 3) lo. */
const NOT_BREAKAGE: readonly FindingKind[] = [
  "thieu-nhan",
  "thieu-placeholder",
  "nut-khong-ten",
  "ngoai-token-mau",
  "ngoai-token-chu",
  "ngoai-token-bo-goc",
  "cuon-ngang-trong",
];

const MARK_CSS = `[data-qa-vo]{outline:3px solid #e5484d!important;outline-offset:1px!important;background-color:rgba(229,72,77,.12)!important}`;

/** auditDom chạy trong trang: gửi mã nguồn của hàm (tự chứa) kèm tham số JSON, như qa/check-ui.ts. */
async function runAudit(page: Page, opts: AuditOptions): Promise<Finding[]> {
  const tokens: AuditTokens = { colors: [], radii: [], fontSizes: [] };
  const found: unknown = await page.evaluate(
    `(${auditDom.toString()})(${JSON.stringify(tokens)}, ${JSON.stringify(opts)})`,
  );
  return Array.isArray(found) ? found.filter(isFinding) : [];
}

function isFinding(v: unknown): v is Finding {
  return typeof v === "object" && v !== null && "kind" in v && "where" in v && "detail" in v;
}

/** Cuộn hết trang (và khung nội dung cuộn riêng của máy tính) để soát phần tử fixed ở đáy. */
async function scrollEnd(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const main = document.querySelector("main");
    if (main !== null) main.scrollTop = main.scrollHeight;
  });
}

interface Row {
  page: string;
  width: number;
  fail: boolean;
  f: Finding;
}

const server = await startDevServer(port);
const { base } = server;
const browser = await chromium.launch();
const rows: Row[] = [];
const errors: string[] = [];
try {
  mkdirSync(out, { recursive: true });
  for (const [name, c] of Object.entries(CASES)) {
    for (const width of [...DESKTOP, 390]) {
      const phone = width < 768;
      const ctx = await browser.newContext({
        viewport: { width, height: HEIGHT[width] ?? 800 },
        reducedMotion: "reduce",
        ...(phone ? { hasTouch: true, isMobile: true } : {}),
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${name} ${String(width)}: ${e.message}`));
      await openCase(page, base, c);
      const found = [
        ...(await runAudit(page, { mark: true, cutMarks: true })),
        ...(await scrollEnd(page).then(() => runAudit(page, { mark: true, phase: "bottom" }))),
      ];
      const kinds = phone ? PHONE_KINDS : DESKTOP_KINDS;
      const mine = found.filter((f) => !NOT_BREAKAGE.includes(f.kind));
      for (const f of mine) rows.push({ page: name, width, fail: kinds.includes(f.kind), f });
      if (mine.some((f) => kinds.includes(f.kind))) {
        // Khoanh đỏ mọi chỗ bị báo, cuộn tới chỗ đầu tiên (máy tính cuộn trong khung nội dung, ảnh cả trang không đủ).
        await page.addStyleTag({ content: MARK_CSS });
        await page.evaluate(() => {
          document.querySelector("[data-qa-vo]")?.scrollIntoView({ block: "center" });
        });
        await page.screenshot({ path: join(out, `vo-${name}-${String(width)}.png`) });
      }
      process.stdout.write(
        `${name} ${String(width)}: ${String(mine.filter((f) => kinds.includes(f.kind)).length)} lỗi\n`,
      );
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}

const fails = rows.filter((r) => r.fail);
const line = (r: Row) => `| ${r.page} | ${String(r.width)} | ${r.f.kind} | ${r.f.where} | ${r.f.detail} |`;
const report = [
  "# Máy dò vỡ (qa/do-vo.ts)",
  "",
  `${String(Object.keys(CASES).length)} ca × ${String(DESKTOP.length + 1)} bề ngang. Lỗi: ${String(fails.length)}. Lỗi JS: ${String(errors.length)}.`,
  "",
  "## Lỗi (làm đỏ)",
  "",
  "| Ca | Rộng | Loại | Chỗ | Chi tiết |",
  "|---|---|---|---|---|",
  ...fails.map(line),
  "",
  "## Soát (không làm đỏ: luật chỉ áp ở máy tính, ghi để xem)",
  "",
  "| Ca | Rộng | Loại | Chỗ | Chi tiết |",
  "|---|---|---|---|---|",
  ...rows.filter((r) => !r.fail).map(line),
  "",
  "## Lỗi JavaScript",
  "",
  ...errors.map((e) => `- ${e}`),
  "",
].join("\n");
writeFileSync(join(out, "bao-cao.md"), report);
process.stdout.write(`\n${report}\n`);
if (process.env.GITHUB_STEP_SUMMARY !== undefined)
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, report, { flag: "a" });
process.exit(fails.length > 0 || errors.length > 0 ? 1 : 0);
