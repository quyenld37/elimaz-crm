// Danh sách ca màn thật (Task 721): máy dò vỡ (qa/do-vo.ts) mở và chụp từng ca trên GitHub; test này giữ danh sách đúng
// với mã thật (route có thật, module là thư mục màn, hồ sơ dữ liệu có thật) mà không cần trình duyệt.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROFILES } from "./hardData.ts";
import { SETTINGS_PATH } from "../src/app/menu.ts";
import { MODULES, SHOT_WIDTHS, STATES, realCases, states, taskOf } from "./manThat.ts";
import { listRoutes } from "./routes.ts";

const screensDir = fileURLToPath(new URL("../src/screens", import.meta.url));
const routes = listRoutes(screensDir);
const matches = (url: string) => {
  const path = url.split("?")[0] ?? "";
  return routes.some((r) => new RegExp(`^${r.path.replace(/:[A-Za-z]+/gu, "[^/]+")}$`, "u").test(path));
};

describe("danh sách ca màn thật", () => {
  it("module là vỏ app (vo) hoặc một thư mục màn src/screens/<module>", () => {
    for (const m of Object.keys(MODULES)) {
      if (m !== "vo" && m !== "shell") expect(existsSync(`${screensDir}/${m}`), m).toBe(true);
    }
  });

  it("mỗi ca mở một route có thật, dùng hồ sơ dữ liệu có thật; tên ca không trùng; bề ngang chỉ trong bộ đã chọn", () => {
    const all = realCases();
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
    for (const c of all) {
      expect(matches(c.url), `${c.name}: ${c.url}`).toBe(true);
      expect(Object.keys(PROFILES), c.name).toContain(c.profile);
      for (const w of c.widths ?? []) expect([768, 1024, 1280, 1512, 1920, 390], c.name).toContain(w);
    }
    expect(SHOT_WIDTHS).toEqual([1512, 1280, 390]);
  });

  it("vỏ app (Task 719a): thanh trái thu gọn, mở rộng, màn con, thanh trên ở máy tính; thanh dưới, tấm Thêm ở điện thoại; chỉ soát phần vỏ", () => {
    const vo = realCases().filter((c) => c.module === "vo");
    expect(vo.map((c) => c.name)).toEqual([
      "vo-may-tinh",
      "vo-tim",
      "vo-man-con",
      "vo-mo-rong",
      "vo-dien-thoai",
      "vo-dien-thoai-them",
    ]);
    expect(vo.every((c) => c.onlyShell === true)).toBe(true);
    expect(vo.find((c) => c.name === "vo-dien-thoai-them")?.widths).toEqual([390]);
  });

  it("states(url): đủ trạng thái chuẩn của một màn, mỗi trạng thái một hồ sơ dữ liệu", () => {
    expect(Object.keys(STATES)).toEqual(["thuong", "rong", "mot", "nhieu", "kho", "tai", "loi", "khong-quyen"]);
    const s = states("/khach");
    expect(Object.keys(s)).toEqual(Object.keys(STATES));
    expect(s.nhieu).toEqual({ url: "/khach", profile: "200" });
    expect(s.kho).toEqual({ url: "/khach", profile: "tron" });
    expect(s.tai).toEqual({ url: "/khach", profile: "tai" });
  });
});

// Bảng route của app: cùng import.meta.glob như src/app/screens.ts (mỗi route.tsx xuất `screens`), cộng trang Tất cả
// cài đặt khai ở src/app/router.tsx. Không gõ tay đường nào.
const ROUTE_FILES: Record<string, { screens: readonly { path: string }[] }> = import.meta.glob(
  "../src/screens/*/route.tsx",
  {
    eager: true,
  },
);
const APP_ROUTES = [
  { module: "shell", path: SETTINGS_PATH },
  ...Object.entries(ROUTE_FILES).flatMap(([file, m]) =>
    m.screens.map((s) => ({ module: /screens\/([^/]+)\//u.exec(file)?.[1] ?? "?", path: s.path })),
  ),
];

describe("mọi đường màn thuộc một task (chủ shop 19/12, Task 721)", () => {
  it("đọc được bảng route của app", () => {
    expect(APP_ROUTES.length).toBeGreaterThan(80);
    expect(APP_ROUTES).toContainEqual({ module: "don", path: "/don" });
    expect(APP_ROUTES).toContainEqual({ module: "shell", path: "/cai-dat" });
  });

  it("đường nào chưa có task thì đỏ, kèm tên đường", () => {
    expect(APP_ROUTES.filter((r) => taskOf(r.module, r.path) === undefined).map((r) => r.path)).toEqual([]);
  });

  it("đường Cài đặt theo bảng của kế hoạch bước 4 (mục 4); Đóng gói thuộc Đơn hàng, phần Kho còn lại thuộc 729", () => {
    const of = (path: string) => {
      const r = APP_ROUTES.find((x) => x.path === path);
      return r === undefined ? undefined : taskOf(r.module, r.path);
    };
    expect([of("/cai-dat"), of("/nhan-vien/:id/quyen"), of("/he-thong/tep-bi-mat"), of("/bo-component")]).toEqual([
      735, 735, 735, 735,
    ]);
    expect([of("/cai-dat/don"), of("/settings/carriers/:id"), of("/settings/fulfillment")]).toEqual([726, 727, 727]);
    expect([of("/settings/inbox"), of("/settings/channels/facebook/callback"), of("/website/khoa-dich-vu")]).toEqual([
      730, 730, 733,
    ]);
    expect([of("/ctv/cai-dat"), of("/warehouse/pack"), of("/warehouse/picking-list"), of("/don/moi")]).toEqual([
      732, 719, 729, 722,
    ]);
  });

  it("module của danh sách ca là thư mục màn, vỏ app hay trang chung; mỗi module có số task trong khoảng của bước 4", () => {
    for (const [m, mod] of Object.entries(MODULES)) {
      expect(m === "vo" || m === "shell" || existsSync(`${screensDir}/${m}`), m).toBe(true);
      expect(mod.task >= 719 && mod.task <= 736, m).toBe(true);
    }
  });
});
