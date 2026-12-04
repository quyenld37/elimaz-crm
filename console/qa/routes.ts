// Route của console cho bộ kiểm check-ui (Task 634). Đọc tĩnh `path: "..."` trong src/screens/<nhóm>/route.tsx (quy
// ước src/app/loadScreens.ts) thay vì nạp TSX; tham số `:x` thay bằng một mã giả (API giả trả dữ liệu cho mọi mã).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const QA_ID = "0195f3b2-0000-7000-8000-000000000a01";

export interface QaRoute {
  /** Đường như route.tsx khai, vd. /don/:id. */
  path: string;
  /** Đường mở thật, tham số đã thay. */
  url: string;
  /** Tên thư mục màn (src/screens/<nhóm>). */
  group: string;
}

/** Route khung khai trong src/app/router.tsx, không nằm trong route.tsx của màn nào (Task 663: trang "Tất cả cài đặt"
 * trước đây không được bộ kiểm mở). */
export const SHELL_ROUTES: readonly QaRoute[] = [{ path: "/cai-dat", url: "/cai-dat", group: "shell" }];

export function listRoutes(screensDir: string): QaRoute[] {
  const out: QaRoute[] = [...SHELL_ROUTES];
  for (const group of readdirSync(screensDir).sort()) {
    const file = join(screensDir, group, "route.tsx");
    if (!existsSync(file)) continue;
    for (const m of readFileSync(file, "utf8").matchAll(/\bpath:\s*"(\/[^"]*)"/gu)) {
      const path = m[1] ?? "";
      out.push({ path, url: path.replace(/:[A-Za-z]+/gu, QA_ID), group });
    }
  }
  return out;
}

export interface Selection {
  routes: string[];
  groups: string[];
  all: boolean;
}

export function selectRoutes(all: readonly QaRoute[], sel: Selection): QaRoute[] {
  if (sel.all) return [...all];
  if (sel.routes.length === 0 && sel.groups.length === 0) {
    throw new Error("chọn trang cần kiểm: --route /don, --group don hoặc --all");
  }
  const out: QaRoute[] = [];
  for (const r of sel.routes) {
    const hit = all.find((x) => x.path === r || x.url === r);
    if (hit === undefined) throw new Error(`không có route ${r} (xem danh sách: --list)`);
    out.push(hit);
  }
  for (const g of sel.groups) {
    const hits = all.filter((x) => x.group === g);
    if (hits.length === 0) throw new Error(`không có nhóm ${g} (tên thư mục trong src/screens; xem --list)`);
    for (const h of hits) if (!out.includes(h)) out.push(h);
  }
  return out;
}
