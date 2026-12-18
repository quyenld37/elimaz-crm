// Soát thiết kế bằng `impeccable detect` (bước 3 làm lại giao diện, Task 718; gói impeccable, docs/phu-thuoc.md): mở
// từng ca của trang khung (qa/khungCases.ts, kể cả bước thao tác) ở 1512×767 trong Chromium có cổng DevTools, rồi cho
// impeccable soát đúng trang đang hiện (`--cdp`, không tải lại, không đổi cỡ). Quét mã nguồn không đủ: luật tương phản,
// chữ quá nhỏ, chồng lấp, tràn chỉ chạy trên trang đã vẽ.
// Chỉ nhóm "quality" của impeccable (tương phản, chữ nhỏ, chồng, tràn, sát viền…; không tính advisory) làm CI đỏ. Nhóm
// "slop" (thẻ lồng thẻ, bậc cỡ chữ…) là gu kiểu dáng: chỉ liệt kê để chủ shop xem, vì bố cục đã được chủ shop OK và đổi
// kiểu dáng phải hỏi chủ shop (Task 718). Ca "manh" (trang trưng bày mảnh, mỗi mảnh đặt trong thẻ) không soát.
// Báo cáo bao-cao.md và JSON từng ca. Chạy trên GitHub (workflow do-vo), không chạy trên máy Mac.
//
//   node qa/impeccable.ts <thư mục báo cáo>
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "@playwright/test";
import { CASES, openCase } from "./khungCases.ts";
import { startDevServer, writeReport } from "./qaPage.ts";

const out = process.argv[2] ?? "impeccable";
const port = Number(process.env.CRM_QA_PORT ?? "5165");
const cdp = Number(process.env.CRM_QA_CDP ?? "9335");
const bin = join(import.meta.dirname, "..", "node_modules", ".bin", "impeccable");
const run = promisify(execFile);

interface Finding {
  antipattern?: string;
  category?: string;
  severity?: string;
  snippet?: string;
  selector?: string;
  advisory?: boolean;
}

/** Ca không soát: trang trưng bày mảnh nhỏ, không phải một màn. */
const SKIP = new Set(["manh"]);

/** Chạy detect trên trang đang mở; trả mã thoát và JSON (mã 2 nghĩa là có phát hiện chính, không phải lỗi). */
async function detect(): Promise<{ code: number; json: unknown; stderr: string }> {
  const args = ["detect", "--cdp", String(cdp), "--json", "--no-design-system"];
  try {
    const r = await run(bin, args, { maxBuffer: 32 * 1024 * 1024 });
    return { code: 0, json: JSON.parse(r.stdout) as unknown, stderr: r.stderr };
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    const code = typeof err.code === "number" ? err.code : 1;
    let json: unknown;
    try {
      json = JSON.parse(err.stdout ?? "") as unknown;
    } catch {
      json = null;
    }
    return { code, json, stderr: err.stderr ?? String(e) };
  }
}

/** JSON của detect là mảng phát hiện (một tầng; mảng lồng cũng gom lại). */
function findingsOf(json: unknown): Finding[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((x: unknown) => (Array.isArray(x) ? findingsOf(x) : [x as Finding]));
}

const isBlocking = (f: Finding) => f.advisory !== true && f.severity !== "advisory" && f.category === "quality";
const row = (name: string, f: Finding) =>
  `| ${name} | ${f.category ?? "?"} | ${f.antipattern ?? "?"} | ${(f.snippet ?? "").replaceAll("|", "\\|")} | ${(f.selector ?? "").replaceAll("|", "\\|")} |`;

const server = await startDevServer(port);
const browser = await chromium.launch({ args: [`--remote-debugging-port=${String(cdp)}`] });
const blocking: string[] = [];
const notes: string[] = [];
const failed: string[] = [];
try {
  mkdirSync(out, { recursive: true });
  for (const [name, c] of Object.entries(CASES)) {
    if (SKIP.has(name)) continue;
    const ctx = await browser.newContext({ viewport: { width: 1512, height: 767 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await openCase(page, server.base, c);
    const r = await detect();
    writeFileSync(join(out, `${name}.json`), JSON.stringify(r.json, null, 2));
    // JSON không phải mảng (impeccable đổi dạng đầu ra): coi là không soát được, để CI không xanh giả.
    if (r.code === 1 || !Array.isArray(r.json)) {
      failed.push(`${name}: ${r.stderr.trim().split("\n").slice(-3).join(" ")}`);
    } else {
      for (const f of findingsOf(r.json)) (isBlocking(f) ? blocking : notes).push(row(name, f));
    }
    process.stdout.write(`${name}: mã ${String(r.code)}\n`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}

const head = "| Ca | Nhóm | Luật | Chi tiết | Chỗ |\n|---|---|---|---|---|";
const report = [
  `# impeccable detect: ${String(Object.keys(CASES).length - SKIP.size)} ca ở 1512px`,
  "",
  `Lỗi chất lượng (làm CI đỏ): ${String(blocking.length)}. Ghi chú kiểu dáng, advisory (chủ shop xem): ${String(notes.length)}. Ca không soát được: ${String(failed.length)}.`,
  "",
  ...(blocking.length > 0 ? ["## Lỗi chất lượng", "", head, ...blocking, ""] : []),
  ...(notes.length > 0 ? ["## Ghi chú kiểu dáng, advisory", "", head, ...notes, ""] : []),
  ...(failed.length > 0 ? ["## Không soát được", "", ...failed.map((f) => `- ${f}`), ""] : []),
].join("\n");
writeReport(out, report);
process.exit(blocking.length > 0 || failed.length > 0 ? 1 : 0);
