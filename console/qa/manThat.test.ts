// Danh sách ca màn thật (Task 721): máy dò vỡ (qa/do-vo.ts) mở và chụp từng ca trên GitHub; test này giữ danh sách đúng
// với mã thật (route có thật, module là thư mục màn, hồ sơ dữ liệu có thật) mà không cần trình duyệt.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROFILES } from "./hardData.ts";
import { MODULES, SHOT_WIDTHS, STATES, realCases, states } from "./manThat.ts";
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
      if (m !== "vo") expect(existsSync(`${screensDir}/${m}`), m).toBe(true);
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

  it("vỏ app (Task 719a): thanh trái, thanh trên, hàng tab con ở máy tính; thanh dưới, tấm Thêm ở điện thoại; chỉ soát phần vỏ", () => {
    const vo = realCases().filter((c) => c.module === "vo");
    expect(vo.map((c) => c.name)).toEqual(["vo-may-tinh", "vo-tim", "vo-dien-thoai", "vo-dien-thoai-them"]);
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
