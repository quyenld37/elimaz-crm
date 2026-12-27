// Sinh qa/matrixData.ts từ tài liệu: `cd console && node qa/genMatrix.ts && npx prettier --write qa/matrixData.ts`.
// 438 dòng của Nhanh: tên, ô tích ở docs/luong-nhanh/phan-quyen.md mục 7; loại, khóa đang có ở
// docs/plan/phan-quyen-bang-khop.md. Dòng của module chỉ CRM có: mục "Dòng thêm ở cuối bảng" của bảng khớp.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { CRM_WITH, READY_WITHOUT_KEY, ROLES, ROW_KEYS } from "./matrixKeys.ts";
import type { SeedRow } from "./matrixSeed.ts";

const root = new URL("../../", import.meta.url);
const doc = (path: string) => readFileSync(new URL(path, root), "utf8");
const BANG_KHOP = "docs/plan/phan-quyen-bang-khop.md";
const CRM_MARK = "**Dòng của module chỉ CRM có**";

function must<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`thiếu ${what}`);
  return v;
}
/** Đoạn đứng sau (1) hay trước (0) mốc đầu tiên. */
const part = (text: string, mark: string, i: 0 | 1) => must(text.split(mark)[i], mark);
const cells = (line: string) =>
  line
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
const isData = (line: string) =>
  line.startsWith("| ") && !line.startsWith("| Chức năng |") && !line.startsWith("| Loại |");
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/đ/gu, "d")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");

/** Loại và khóa đang có của 438 dòng, theo thứ tự. */
const kinds = part(part(doc(BANG_KHOP), "## Dòng thêm ở cuối bảng", 0), "\n## Sản phẩm\n", 1)
  .split("\n")
  .filter((l) => isData(l) && !l.startsWith("| **"))
  .map((l) => {
    const [name, kind] = cells(l);
    return { name, kind };
  });

const rows: SeedRow[] = [];
const used = new Set<string>();
let module: SeedRow | undefined;
let group: SeedRow | undefined;
let at = 0;
const push = (row: SeedRow) => {
  rows.push(row);
  return row;
};
const header = (name: string, parent: SeedRow | undefined, prefix = ""): SeedRow =>
  push({
    id: parent === undefined ? `${prefix}${slug(name)}` : `${parent.id}/${slug(name)}`,
    parentId: parent?.id ?? null,
    level: parent === undefined ? 1 : 2,
    name,
    state: "locked",
    defaultFor: [],
  });

const section7 = part(doc("docs/luong-nhanh/phan-quyen.md"), "\n## 7. ", 1);
for (const line of section7.split("\n")) {
  if (line.startsWith("### ")) {
    module = header(line.slice(4).trim(), undefined);
    group = undefined;
    continue;
  }
  if (module === undefined || !isData(line)) continue;
  const [name = "", ...ticks] = cells(line);
  if (name.startsWith("**")) {
    group = header(name.replaceAll("**", ""), module);
    continue;
  }
  const kind = kinds[at++];
  if (kind?.name !== name) throw new Error(`hai tài liệu lệch dòng ${String(at)}: ${name} / ${String(kind?.name)}`);
  const path = `${module.name}>${name}`;
  const key = ROW_KEYS.find((x) => x.row === path);
  if (key !== undefined) used.add(path);
  const waiting = kind.kind === "Chờ máy chủ";
  const parent = group ?? module;
  push({
    id: `${parent.id}/${slug(name)}`,
    parentId: parent.id,
    level: 3,
    name,
    state:
      name === "Xem toàn bộ khách hàng"
        ? "locked"
        : key !== undefined || READY_WITHOUT_KEY.includes(path)
          ? "ready"
          : waiting
            ? "waiting"
            : "locked",
    ...(key === undefined ? {} : { key: key.key }),
    ...(key?.with === undefined ? {} : { with: key.with }),
    ...(kind.kind === "Tách quyền" || kind.kind === "Có sẵn quyền" ? { needsKey: true } : {}),
    defaultFor: ROLES.filter((_, i) => ticks[i] === "x").map(([role]) => role),
  });
}
if (at !== kinds.length) throw new Error(`thiếu dòng: ${String(at)}/${String(kinds.length)}`);
const unused = ROW_KEYS.filter((x) => !used.has(x.row));
if (unused.length > 0) throw new Error(`khóa không tìm thấy dòng: ${unused.map((x) => x.row).join(", ")}`);

// Bảng dòng CRM thêm; nhánh này chưa có mục đó thì đọc ở nhánh tài liệu của điều phối.
let khop = doc(BANG_KHOP);
if (!khop.includes(CRM_MARK)) {
  khop = execFileSync("git", ["show", `docs/phan-quyen-dong-them-2512:${BANG_KHOP}`], {
    cwd: root,
    encoding: "utf8",
  });
}
const crm = part(part(khop, CRM_MARK, 1), "\nNgười có Lập kỳ chi", 0);
module = undefined;
const website: { name: string; key: string }[] = [];
for (const line of crm.split("\n")) {
  if (!line.startsWith("| ") || line.startsWith("| Module |")) continue;
  const [mod = "", name = "", key = "", state = "", ticks = ""] = cells(line);
  if (mod === "Website") {
    website.push({ name, key: key.replaceAll("`", "") });
    continue;
  }
  if (module?.name !== mod) {
    module = header(mod, undefined, "crm/");
    group = header(mod, module);
  }
  const k = key.replaceAll("`", "");
  const short = ticks.split(",").map((t) => t.trim());
  push({
    id: `${must(group, name).id}/${slug(name)}`,
    parentId: must(group, name).id,
    level: 3,
    name,
    state: state === "ready" ? "ready" : "locked",
    ...(state === "ready" ? { key: k } : {}),
    ...(CRM_WITH[k] === undefined ? {} : { with: CRM_WITH[k] }),
    defaultFor: ROLES.filter(([, , s]) => short.includes(s)).map(([role]) => role),
  });
}

// Module Website có sẵn ở Nhanh: dòng CRM thêm nằm cuối module đó, thành một nhóm riêng; đều tích sẵn cho Giám đốc.
const websiteGroup = { id: "crm/website", parentId: "website", level: 2, state: "locked" } as const;
rows.splice(
  rows.findLastIndex((r) => r.id.startsWith("website/")) + 1,
  0,
  { ...websiteGroup, name: "Kết nối website với CRM", defaultFor: [] },
  ...website.map(({ name, key }): SeedRow => ({
    id: `${websiteGroup.id}/${slug(name)}`,
    parentId: websiteGroup.id,
    level: 3,
    name,
    state: "ready",
    key,
    ...(CRM_WITH[key] === undefined ? {} : { with: CRM_WITH[key] }),
    defaultFor: ["director"],
  })),
);

// Ô chủ shop cho tích sẵn thêm so với Nhanh.
const extra = part(part(doc(BANG_KHOP), "**Ô CRM tích sẵn thêm so với Nhanh.**", 1), "\n## ", 0);
for (const line of extra.split("\n")) {
  if (!line.startsWith("| ") || line.startsWith("| Module |")) continue;
  const [mod = "", name = "", ticks = ""] = cells(line);
  const id = must(
    rows.find((r) => r.level === 3 && r.name === name && r.id.startsWith(`${slug(mod)}/`)),
    `${mod}>${name}`,
  );
  const short = ticks.split(",").map((t) => t.trim());
  id.defaultFor = ROLES.filter(([role, , s]) => id.defaultFor.includes(role) || short.includes(s)).map(
    ([role]) => role,
  );
}

// Dòng tiêu đề: tích được, chờ hay khóa theo các dòng con.
for (const row of rows.filter((r) => r.level < 3)) {
  const under = rows.filter((r) => r.level === 3 && r.id.startsWith(`${row.id}/`));
  row.state = under.some((r) => r.state === "ready")
    ? "ready"
    : under.some((r) => r.state === "waiting")
      ? "waiting"
      : "locked";
}

writeFileSync(
  new URL("./matrixData.ts", import.meta.url),
  `// Tệp sinh bằng qa/genMatrix.ts, không sửa tay.\nimport type { SeedRow } from "./matrixSeed.ts";\n\n` +
    `export const SEED_ROWS: readonly SeedRow[] = [\n${rows.map((r) => `  ${JSON.stringify(r)},`).join("\n")}\n];\n`,
);
console.log(`${String(rows.length)} dòng, ${String(at)} dòng Nhanh`);
