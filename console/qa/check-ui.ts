// Bộ kiểm chống vỡ giao diện (Task 634, đợt UI ux-2911). Mở từng route của console trên Vite dev, API giả sinh từ
// openapi.yaml theo hồ sơ dữ liệu khó (qa/hardData.ts), ở các bề ngang 1512/1280/390, rồi báo bằng chữ: cuộn ngang,
// phần tử tràn/che, ô thiếu nhãn/placeholder, nút không tên, màu/cỡ chữ/bo góc ngoài token, lỗi JS, đường API lạ.
// Không phải test e2e: không có đúng/sai theo kịch bản, chỉ soát trang. Cách chạy: README.md của console.
//
//   npm run check-ui -- --route /don                 một route (ba bề ngang, bốn hồ sơ mặc định)
//   npm run check-ui -- --group don --group khach    cả nhóm (tên thư mục src/screens)
//   npm run check-ui -- --all --widths 390 --profiles kho
//   npm run check-ui -- --list                       liệt kê route, nhóm, hồ sơ
//
// Thoát 0 khi không thấy lỗi, 1 khi có lỗi, 2 khi sai tham số. Mọi yêu cầu /api, /health bị chặn bằng API giả (không
// lọt ra máy chủ nào). Cổng Vite mặc định 5149 (CRM_QA_PORT; không dùng 4175, 4176, 4180, 4181), hoặc --url của một
// Vite đang chạy.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Page, type Route } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import { auditDom, collectTokens, type AuditTokens, type Finding } from "./audit.ts";
import { QA_HOST, fakeResponse, loadSpec } from "./fakeApi.ts";
import { DEFAULT_PROFILES, PROFILES, PROFILE_NAMES, isProfileName, type ProfileName } from "./hardData.ts";
import { listRoutes, selectRoutes, type QaRoute } from "./routes.ts";

/**
 * Thang cỡ chữ và bo góc được dùng (QĐ-634-3): cỡ chữ = các cỡ của ui.css, styles.css và mockup ux-2911 đã duyệt
 * (bo-component, man-chinh); bo góc = biến --r* của styles.css (8, 12, 16 px từ 12/12, Task 683) cộng 3, 4 px mockup bo-component dùng
 * cho ô tích và ảnh nhỏ. Bo tròn hẳn (viên thuốc, hình tròn) luôn được.
 */
export const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 34];
export const EXTRA_RADII = [3, 4];
const DEFAULT_WIDTHS = [1512, 1280, 390];
const HEIGHT: Record<number, number> = { 390: 844, 360: 780, 1512: 767 };
const FORBIDDEN_PORTS = [4175, 4176, 4180, 4181];
/** Không còn yêu cầu API mới trong chừng này thì coi như trang đã vẽ xong (chờ cả khung xương 300 ms). */
const QUIET_MS = 600;
const MAX_WAIT_MS = 10_000;
const PER_KIND = 8;
/** Ảnh PNG 1×1 xám trả cho mọi ảnh của API giả. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

const LABEL: Record<Finding["kind"] | "loi-js" | "api-la", string> = {
  "cuon-ngang": "Cuộn ngang cả trang",
  "cuon-ngang-trong": "Khung cuộn ngang bên trong (soát)",
  "tran-mep": "Tràn mép phải",
  "tran-chu": "Chữ tràn khung",
  "cat-chu": "Chữ bị cắt, không có …",
  che: "Bị che",
  "thieu-nhan": "Ô thiếu nhãn",
  "thieu-placeholder": "Ô thiếu chữ gợi ý",
  "nut-khong-ten": "Nút không tên",
  "ngoai-token-mau": "Màu ngoài token",
  "ngoai-token-chu": "Cỡ chữ ngoài thang",
  "ngoai-token-bo-goc": "Bo góc ngoài token",
  "loi-js": "Lỗi JavaScript",
  "api-la": "Đường API không có trong hợp đồng",
};

interface Row {
  kind: keyof typeof LABEL;
  where: string;
  detail: string;
}

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

function usage(msg: string): never {
  process.stderr.write(`check-ui: ${msg}\nXem: npm run check-ui -- --help\n`);
  process.exit(2);
}

function parse() {
  const { values } = parseArgs({
    options: {
      route: { type: "string", multiple: true, default: [] },
      group: { type: "string", multiple: true, default: [] },
      all: { type: "boolean", default: false },
      widths: { type: "string" },
      profiles: { type: "string" },
      url: { type: "string" },
      out: { type: "string" },
      shots: { type: "string" },
      list: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  const widths = (values.widths ?? DEFAULT_WIDTHS.join(","))
    .split(",")
    .map((w) => Number(w.trim()))
    .filter((w) => Number.isInteger(w) && w > 0);
  if (widths.length === 0) usage("--widths cần số, vd. 1512,1280,390");
  const profiles: ProfileName[] = [];
  for (const p of (values.profiles ?? DEFAULT_PROFILES.join(",")).split(",")) {
    const name = p.trim();
    if (!isProfileName(name)) usage(`hồ sơ lạ "${name}"; có: ${PROFILE_NAMES.join(", ")}`);
    profiles.push(name);
  }
  return { ...values, widths, profiles };
}

/**
 * Đợi trang vẽ xong: ứng dụng đã gọi API giả ít nhất một lần sau khi mở (/me), rồi API im lặng QUIET_MS, rồi hai
 * khung hình. Tối đa MAX_WAIT_MS (trang không gọi API nào thì chờ đủ hạn rồi soát).
 */
async function settle(page: Page, hits: () => { n: number; last: number }, before: number): Promise<void> {
  const start = Date.now();
  await page.waitForLoadState("domcontentloaded");
  while (Date.now() - start < MAX_WAIT_MS) {
    const h = hits();
    if (h.n > before && Date.now() - h.last >= QUIET_MS) break;
    await page.waitForTimeout(100);
  }
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            done();
          });
        });
      }),
  );
}

/** auditDom chạy trong trang: gửi mã nguồn của hàm (tự chứa) kèm tham số dạng JSON. */
async function runAudit(page: Page, tokens: AuditTokens, phase: "top" | "bottom"): Promise<Finding[]> {
  const expr = `(${auditDom.toString()})(${JSON.stringify(tokens)}, ${JSON.stringify({ phase })})`;
  const found: unknown = await page.evaluate(expr);
  return Array.isArray(found) ? found.filter(isFinding) : [];
}

function isFinding(v: unknown): v is Finding {
  return typeof v === "object" && v !== null && "kind" in v && "where" in v && "detail" in v;
}

function group(rows: Row[]): string[] {
  const lines: string[] = [];
  const kinds = [...new Set(rows.map((r) => r.kind))];
  for (const k of kinds) {
    const list = rows.filter((r) => r.kind === k);
    lines.push(`  [${LABEL[k]}] ${String(list.length)} chỗ`);
    for (const r of list.slice(0, PER_KIND)) lines.push(`    - ${r.where}: ${r.detail}`);
    if (list.length > PER_KIND) lines.push(`    … và ${String(list.length - PER_KIND)} chỗ nữa`);
  }
  return lines;
}

function dedupe(rows: Row[]): Row[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.kind}|${r.where}|${r.detail}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function main() {
  const args = parse();
  if (args.help) {
    process.stdout.write(
      "npm run check-ui -- (--route /don | --group don | --all) [--widths 1512,1280,390] " +
        `[--profiles ${DEFAULT_PROFILES.join(",")}] [--url http://127.0.0.1:5149] [--out bao-cao.txt] [--shots thu-muc-anh]` +
        " | --list\n" +
        `Hồ sơ: ${PROFILE_NAMES.map((p) => `${p} (${PROFILES[p].label})`).join("; ")}\n`,
    );
    return 0;
  }
  const routes = listRoutes(here("../src/screens"));
  if (args.list) {
    for (const r of routes) process.stdout.write(`${r.group.padEnd(16)} ${r.path}\n`);
    process.stdout.write(`\nHồ sơ: ${PROFILE_NAMES.map((p) => `${p} (${PROFILES[p].label})`).join("; ")}\n`);
    return 0;
  }
  let chosen: QaRoute[];
  try {
    chosen = selectRoutes(routes, { routes: args.route, groups: args.group, all: args.all });
  } catch (e) {
    usage(e instanceof Error ? e.message : String(e));
  }
  const spec = loadSpec(here("../../openapi/openapi.yaml"));

  let server: ViteDevServer | undefined;
  let base = args.url;
  if (base === undefined) {
    const port = Number(process.env.CRM_QA_PORT ?? "5149");
    if (FORBIDDEN_PORTS.includes(port)) usage(`cổng ${String(port)} dành cho website, chọn cổng khác`);
    server = await createServer({
      configFile: here("../vite.config.ts"),
      root: here(".."),
      logLevel: "error",
      server: { port, strictPort: true, host: "127.0.0.1" },
    });
    await server.listen();
    base = `http://127.0.0.1:${String(port)}`;
  }
  const origin = new URL(base).origin;
  const lines: string[] = [];
  let runs = 0;
  let bad = 0;
  let total = 0;
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    for (const profile of args.profiles) {
      const context = await browser.newContext();
      // Chỉ Vite (origin của trang) đi qua mạng; ảnh, liên kết của API giả (QA_HOST) nhận ảnh giả; mọi origin khác bị
      // chặn, để bộ kiểm không gửi yêu cầu nào ra ngoài. Khai sau nên chạy trước đường /api bên dưới; cùng origin thì
      // nhường (fallback) cho đường /api hoặc cho Vite.
      await context.route("**/*", async (route: Route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin) await route.fallback();
        else if (url.hostname === QA_HOST) await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
        else await route.abort("blockedbyclient");
      });
      const page = await context.newPage();
      const hits = { n: 0, last: Date.now() };
      const unknown: string[] = [];
      const jsErrors: string[] = [];
      page.on("pageerror", (e) => jsErrors.push(e.message));
      await page.route(
        (u) => /^\/(api|health)\//u.test(u.pathname),
        async (route: Route) => {
          const req = route.request();
          const url = new URL(req.url());
          // Luồng realtime: mở và im (không trả lời), như e2e/fixtures.ts.
          if (url.pathname === "/api/v1/stream") return;
          hits.n++;
          hits.last = Date.now();
          const r = fakeResponse(spec, req.method(), url.pathname, profile);
          if (r.unknown === true) unknown.push(`${req.method()} ${url.pathname}`);
          await route.fulfill({
            status: r.status,
            contentType: "application/json",
            body: r.body === null && r.status === 204 ? "" : JSON.stringify(r.body),
          });
        },
      );
      let tokens: AuditTokens | undefined;
      for (const route of chosen) {
        for (const width of args.widths) {
          await page.setViewportSize({ width, height: HEIGHT[width] ?? 900 });
          unknown.length = 0;
          jsErrors.length = 0;
          const before = hits.n;
          // Lần mở đầu Vite còn gom thư viện (có thể tải lại trang), nên hạn chờ rộng.
          await page.goto(`${base}${route.url}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
          await settle(page, () => hits, before);
          // CRM_QA_CLICK="Lên đơn cho khách này": bấm nút (hay tab) có chữ đó rồi mới kiểm/chụp (xem hộp thoại, tab khác).
          const clickText = process.env.CRM_QA_CLICK;
          if (clickText !== undefined && clickText !== "") {
            const name = { name: clickText };
            await page.getByRole("button", name).or(page.getByRole("tab", name)).first().click({ timeout: 10_000 });
            await settle(page, () => hits, hits.n);
          }
          if (tokens === undefined) {
            const found = await page.evaluate(collectTokens, FONT_SIZES);
            tokens = { ...found, radii: [...new Set([...found.radii, ...EXTRA_RADII])].sort((a, b) => a - b) };
          }
          if (args.shots !== undefined) {
            mkdirSync(args.shots, { recursive: true });
            const name = `${route.path.replace(/[/:]+/gu, "_").replace(/^_/u, "")}-${String(width)}-${profile}.png`;
            await page.screenshot({ path: join(args.shots, name), timeout: 60_000 });
          }
          const heading =
            (await page
              .locator("h1")
              .first()
              .textContent({ timeout: 1000 })
              .catch(() => null)) ?? "?";
          const top = await runAudit(page, tokens, "top");
          await page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
          });
          await page.waitForTimeout(150);
          const bottom = await runAudit(page, tokens, "bottom");
          const rows: Row[] = dedupe([
            ...top,
            ...bottom,
            ...jsErrors.map((m): Row => ({ kind: "loi-js", where: "trang", detail: m })),
            ...unknown.map((u): Row => ({ kind: "api-la", where: "API giả", detail: u })),
          ]);
          runs++;
          total += rows.length;
          if (rows.length > 0) bad++;
          const block = [
            `== ${route.path} · ${String(width)}px · ${profile} (${PROFILES[profile].label}) · tiêu đề "${heading.trim()}"`,
            ...(rows.length === 0 ? ["  ✓ không thấy lỗi"] : group(rows)),
          ];
          lines.push(...block);
          process.stdout.write(`${block.join("\n")}\n`);
        }
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await server?.close();
  }
  const summary = `TỔNG: ${String(runs)} lượt (route × bề ngang × hồ sơ), ${String(bad)} lượt có lỗi, ${String(total)} lỗi`;
  lines.push("", summary);
  process.stdout.write(`\n${summary}\n`);
  if (args.out !== undefined) writeFileSync(args.out, `${lines.join("\n")}\n`);
  return total === 0 ? 0 : 1;
}

process.exitCode = await main();
