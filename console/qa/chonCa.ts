// Chọn ca chạy cho máy dò vỡ và chụp ảnh (Task 719c, chủ shop 19/12: "sửa case nào cũng thế chứ, chỉ test những case
// ảnh hưởng thôi"): mọi lượt chỉ chạy ca bị ảnh hưởng, suy từ các tệp đổi so với commit cha. Không có lượt chạy đủ bắt
// buộc; đổi phần dùng chung (khung, components/ui, theme, gói) thì tự chạy đủ.
//
//   node qa/chonCa.ts <tệp kết quả JSON>   (đọc `git diff --name-only HEAD^ HEAD`; ghi thêm GITHUB_OUTPUT nếu có)

/** Bước của workflow: do-vo (khung + màn thật), so-mau, so-anh, impeccable, ảnh mẫu, ảnh khung. */
export interface Chon {
  /** Các ca của trang khung (khung-1812.html): do-vo phần khung. */
  khung: boolean;
  /** Module màn thật cần soát (khóa của MODULES trong qa/manThat.ts); "all" là mọi module. */
  modules: "all" | string[];
  soMau: boolean;
  soAnh: boolean;
  impeccable: boolean;
  /** Ảnh trang mẫu mau-1812 (workflow mau-giao-dien). */
  anhMau: boolean;
  /** Lý do, mỗi tệp đổi một dòng ngắn. */
  why: string[];
}

const ALL: Omit<Chon, "why"> = {
  khung: true,
  modules: "all",
  soMau: true,
  soAnh: true,
  impeccable: true,
  anhMau: true,
};

/** Tệp đổi → phần bị ảnh hưởng. Thứ tự: luật đầu tiên khớp thắng; tệp console không khớp luật nào thì chạy đủ. */
const RULES: [RegExp, Partial<Omit<Chon, "why">> | "all" | "none", string][] = [
  [/^console\/.*\.test\.tsx?$/u, "none", "test đơn vị (CI khác chạy)"],
  [/^console\/qa\/(js-yaml|khoaKhung|khongDungBoCu)\.|^console\/qa\/lintRule\.ts$/u, "none", "luật lint"],
  [
    /^console\/(src\/khung1812\/|khung-1812\.html$|qa\/khungCases\.ts$)/u,
    { khung: true, soMau: true, soAnh: true, impeccable: true, anhMau: true },
    "trang khung",
  ],
  [/^console\/(src\/mau1812\/|mau-1812\.html$|qa\/mau1812-shot\.ts$)/u, { soMau: true, anhMau: true }, "trang mẫu"],
  [/^console\/qa\/(soMau|so-mau)\.ts$/u, { soMau: true }, "bộ so mẫu"],
  [/^console\/qa\/(so-anh\.|anh-chuan\/)/u, { soAnh: true }, "so ảnh chuẩn"],
  [/^console\/qa\/impeccable\.ts$/u, { impeccable: true }, "impeccable"],
  [/^console\/qa\/khung1812-shot\.ts$/u, { anhMau: true }, "ảnh khung"],
  [/^console\/qa\/manThat\.ts$/u, { modules: "all" }, "ca màn thật"],
  [
    /^console\/qa\/(do-vo|audit|qaPage|fakeApi|hardData|routes|shot)\.ts$/u,
    { khung: true, modules: "all" },
    "máy dò vỡ",
  ],
  [
    /^console\/src\/(shell|app|api|realtime)\/|^console\/src\/main\.tsx$|^console\/index\.html$/u,
    { modules: "all" },
    "vỏ app, dùng ở mọi màn thật",
  ],
  [/^console\/qa\/chonCa\.ts$|^\.github\/workflows\/(do-vo|mau-giao-dien)\.yml$/u, "all", "cách chạy"],
  [/^console\//u, "all", "phần dùng chung (khung, components/ui, theme, gói)"],
  [/./u, "none", "không thuộc màn hình"],
];

export function chon(files: readonly string[]): Chon {
  const c: Chon = { khung: false, modules: [], soMau: false, soAnh: false, impeccable: false, anhMau: false, why: [] };
  const mods = new Set<string>();
  for (const f of files) {
    const screen = /^console\/src\/screens\/([^/]+)\//u.exec(f);
    if (screen?.[1] !== undefined && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx")) {
      mods.add(screen[1]);
      c.why.push(`${f}: màn của module ${screen[1]}`);
      continue;
    }
    for (const [re, hit, why] of RULES) {
      if (!re.test(f)) continue;
      c.why.push(`${f}: ${why}`);
      if (hit === "all") Object.assign(c, ALL);
      else if (hit !== "none") Object.assign(c, hit);
      break;
    }
  }
  if (c.modules !== "all") c.modules = [...mods].sort();
  return c;
}

/** Dòng đầu báo cáo: chạy gì, bỏ bao nhiêu ca, vì sao (để không ai đọc nhầm là đã kiểm hết). */
export function summary(c: Chon, total: { khung: number; real: number }, ran: { khung: number; real: number }): string {
  const skip = total.khung + total.real - ran.khung - ran.real;
  const mods = c.modules === "all" ? "mọi module" : c.modules.length === 0 ? "không module nào" : c.modules.join(", ");
  return skip === 0
    ? "Chạy đủ mọi ca."
    : `Chỉ chạy ca bị ảnh hưởng: ${String(ran.khung)}/${String(total.khung)} ca khung, ${String(ran.real)}/${String(total.real)} ca màn thật (${mods}); bỏ ${String(skip)} ca vì tệp đổi không chạm tới.`;
}

if (import.meta.main) {
  const { execFileSync } = await import("node:child_process");
  const { appendFileSync, writeFileSync } = await import("node:fs");
  let files: string[] | null = null;
  if (process.env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    try {
      files = execFileSync("git", ["diff", "--name-only", "HEAD^", "HEAD"], { encoding: "utf8" })
        .split("\n")
        .filter((l) => l !== "");
    } catch {
      files = null; // không có commit cha (clone nông): chạy đủ
    }
  }
  const c = files === null ? { ...ALL, why: ["bấm tay hoặc không đọc được commit cha: chạy đủ"] } : chon(files);
  writeFileSync(process.argv[2] ?? "qa-chon.json", JSON.stringify(c, null, 2));
  const out = process.env.GITHUB_OUTPUT;
  if (out !== undefined) {
    const doVo = c.khung || c.modules === "all" || c.modules.length > 0;
    const kv = {
      "do-vo": doVo,
      "so-mau": c.soMau,
      "so-anh": c.soAnh,
      impeccable: c.impeccable,
      "anh-mau": c.anhMau,
      khung: c.khung,
    };
    appendFileSync(
      out,
      Object.entries(kv)
        .map(([k, v]) => `${k}=${String(v)}\n`)
        .join(""),
    );
  }
  const text = `## Chọn ca (qa/chonCa.ts)\n\n${JSON.stringify(c, null, 2)}\n`;
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY !== undefined) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}
