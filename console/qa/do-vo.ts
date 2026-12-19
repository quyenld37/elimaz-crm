// Máy dò vỡ giao diện mới (Task 716; chủ shop OK 18/12, bước 3 của docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md):
// mở từng màn × từng trạng thái của trang khung (khung-1812.html, dữ liệu giả khó) trong Chromium rồi soát bằng
// qa/audit.ts. Máy tính bảng 768, 1024 và máy tính 1280, 1512, 1920 kiểm kỹ (768, 1024 thêm theo chủ shop 18/12): cuộn ngang, tràn mép, chữ tràn, chữ bị cắt ngoài chỗ cố ý "…"
// (data-cat-chu), chữ bị bóp, chữ đè chữ, nút bị che. Điện thoại 390 chỉ kiểm cuộn ngang, tràn mép, chữ đè chữ (lỗi khác
// ở 390 ghi "soát", không làm đỏ). Có lỗi: thoát 1, ghi báo cáo và ảnh khoanh đỏ chỗ vỡ. Chạy trên GitHub Actions
// (workflow do-vo.yml), không chạy trên máy Mac (luật chủ shop). Chỉ đo "vỡ", không đo "xấu".
//
// Task 721: soát cả màn thật (qa/manThat.ts: ca theo module, API giả dữ liệu khó qa/fakeApi.ts) và chụp ảnh mỗi ca
// màn thật ở 1512, 1280, 390 vào <thư mục kết quả>/anh (artifact do-vo) để chủ shop duyệt.
//
//   node qa/do-vo.ts <thư mục kết quả>
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { runAuditIn, type AuditOptions, type Finding, type FindingKind } from "./audit.ts";
import { loadSpec } from "./fakeApi.ts";
import { summary, type Chon } from "./chonCa.ts";
import { CASES, openCase } from "./khungCases.ts";
import { SHOT_WIDTHS, openRealCase, realCases } from "./manThat.ts";
import { startDevServer, writeReport } from "./qaPage.ts";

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

/** auditDom trong trang, không soát token (luật token để lô khóa lo). */
const runAudit = (page: Page, opts: AuditOptions): Promise<Finding[]> =>
  runAuditIn(page, { colors: [], radii: [], fontSizes: [] }, opts);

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
const spec = loadSpec(fileURLToPath(new URL("../../openapi/openapi.yaml", import.meta.url)));
const browser = await chromium.launch();
const rows: Row[] = [];
const errors: string[] = [];
const shots: string[] = [];
const crashes: string[] = [];

/** console.error của trang là lỗi JS (vd React "two children with the same key"), trừ dòng trình duyệt tự ghi khi API
 *  giả trả lỗi hay chặn origin khác (ca lỗi, ca tải cố ý). Mỗi ca × bề ngang ghi mỗi câu một lần. */
function consoleError(text: string): boolean {
  return !text.startsWith("Failed to load resource");
}

/** Mở một ca ở một bề ngang, soát, khoanh đỏ chỗ vỡ; `shot` thì chụp thêm ảnh duyệt (khung nhìn) vào anh/. */
async function check(name: string, width: number, open: (p: Page) => Promise<void>, shot: boolean) {
  const phone = width < 768;
  const ctx = await browser.newContext({
    viewport: { width, height: HEIGHT[width] ?? 800 },
    reducedMotion: "reduce",
    deviceScaleFactor: 2, // ảnh anh/, vo-* gửi chủ shop xem trên màn Retina
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  const page = await ctx.newPage();
  const seen = new Set<string>();
  const jsError = (text: string) => {
    const t = text.replace(/\s+/g, " ").slice(0, 200);
    if (seen.has(t)) return;
    seen.add(t);
    errors.push(`${name} ${String(width)}: ${t}`);
  };
  page.on("pageerror", (e) => {
    jsError(e.message);
  });
  page.on("console", (m) => {
    if (m.type() !== "error" || !consoleError(m.text())) return;
    // React ghi khuôn "%s" kèm tham số (vd giá trị key trùng): điền tham số vào để báo cáo chỉ ra được chỗ.
    void Promise.all(m.args().map((a) => a.jsonValue().catch(() => undefined)))
      .then((args) => {
        // Trang đã đóng trước khi đọc được tham số: ghi chữ gốc, không ghi "?".
        if (args.includes(undefined)) throw new Error("args");
        const [fmt, ...rest] = args.map((v) => (typeof v === "string" ? v : JSON.stringify(v)));
        jsError((fmt ?? m.text()).replace(/%[sdoOic]/gu, () => rest.shift() ?? ""));
      })
      .catch(() => {
        jsError(m.text());
      });
  });
  try {
    await audit();
  } catch (e) {
    // Ca sập (nút bị khóa, chờ quá giờ) ghi lại rồi chạy tiếp, không mất các ca sau trên cùng máy.
    crashes.push(`${name} ${String(width)}: ${(e instanceof Error ? e.message : String(e)).split("\n")[0] ?? ""}`);
    process.stdout.write(`${name} ${String(width)}: ca sập\n`);
  } finally {
    await ctx.close();
  }

  async function audit() {
    await open(page);
    if (shot) {
      const file = `${name}-${String(width)}.png`;
      await page.screenshot({ path: join(out, "anh", file) });
      shots.push(file);
    }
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
  }
}

// Task 719c: chỉ chạy ca bị ảnh hưởng (qa/chonCa.ts ghi QA_CHON); không có tệp chọn thì chạy đủ.
const pick = process.env.QA_CHON;
const chosen: Chon | null =
  pick !== undefined && existsSync(pick) ? (JSON.parse(readFileSync(pick, "utf8")) as Chon) : null;
const allReal = realCases();
const mods = chosen?.modules ?? "all";
const real = mods === "all" ? allReal : allReal.filter((c) => mods.includes(c.module));
const khungCases = chosen === null || chosen.khung ? Object.entries(CASES) : [];
// Chia máy (chủ shop 20/12, do-vo.yml matrix): mỗi máy chạy lượt (ca × bề ngang) có chỉ số % DO_VO_SHARDS == DO_VO_SHARD.
const shards = Number(process.env.DO_VO_SHARDS ?? "1");
const shard = Number(process.env.DO_VO_SHARD ?? "0");
const runs: (() => Promise<void>)[] = [
  ...khungCases.flatMap(([name, c]) =>
    [...DESKTOP, 390].map((width) => () => check(name, width, (p) => openCase(p, base, c), false)),
  ),
  ...real.flatMap((c) =>
    (c.widths ?? [...DESKTOP, 390]).map(
      (width) => () => check(c.name, width, (p) => openRealCase(p, base, spec, c), SHOT_WIDTHS.includes(width)),
    ),
  ),
].filter((_, i) => i % shards === shard);
try {
  mkdirSync(join(out, "anh"), { recursive: true });
  for (const run of runs) await run();
} finally {
  await browser.close();
  await server.close();
}

const fails = rows.filter((r) => r.fail);
const line = (r: Row) => `| ${r.page} | ${String(r.width)} | ${r.f.kind} | ${r.f.where} | ${r.f.detail} |`;
const report = [
  "# Máy dò vỡ (qa/do-vo.ts)",
  "",
  chosen === null
    ? "Chạy đủ mọi ca (không có tệp chọn ca)."
    : summary(
        chosen,
        { khung: Object.keys(CASES).length, real: allReal.length },
        { khung: khungCases.length, real: real.length },
      ),
  "",
  shards > 1 ? `Máy ${String(shard + 1)}/${String(shards)}: ${String(runs.length)} lượt (ca × bề ngang).` : "",
  "",
  `${String(khungCases.length)} ca khung × ${String(DESKTOP.length + 1)} bề ngang; ${String(real.length)} ca màn thật (${[...new Set(real.map((c) => c.module))].join(", ")}). Lỗi: ${String(fails.length)}. Ca sập: ${String(crashes.length)}. Lỗi JS: ${String(errors.length)}.`,
  "",
  `Ảnh màn thật (anh/, ${String(shots.length)} ảnh): ${shots.join(", ")}`,
  "",
  "## Lỗi (làm đỏ)",
  "",
  "| Ca | Rộng | Loại | Chỗ | Chi tiết |",
  "|---|---|---|---|---|",
  ...fails.map(line),
  "",
  "## Ca sập (làm đỏ: không mở được ca, các ca khác vẫn chạy)",
  "",
  ...crashes.map((c) => `- ${c}`),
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
writeReport(out, report);
process.exit(fails.length > 0 || crashes.length > 0 || errors.length > 0 ? 1 : 0);
