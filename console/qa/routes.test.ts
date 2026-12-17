// Danh sách route của bộ kiểm check-ui (Task 634): đọc tĩnh src/screens/*/route.tsx.
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { QA_ID, listRoutes, selectRoutes } from "./routes.ts";

const screensDir = fileURLToPath(new URL("../src/screens", import.meta.url));
const all = listRoutes(screensDir);

describe("listRoutes", () => {
  it("đọc mọi route của các màn, kèm nhóm là tên thư mục màn; tham số :x thay bằng mã giả", () => {
    expect(all.length).toBeGreaterThan(80);
    expect(all).toContainEqual({ path: "/don", url: "/don", group: "don" });
    expect(all).toContainEqual({ path: "/don/:id", url: `/don/${QA_ID}`, group: "don" });
    expect(all.every((r) => !r.url.includes(":"))).toBe(true);
  });
});

describe("selectRoutes", () => {
  it("--route lấy đúng đường (có hay không tham số), --group lấy cả nhóm, --all lấy hết", () => {
    expect(selectRoutes(all, { routes: ["/don"], groups: [], all: false }).map((r) => r.path)).toEqual(["/don"]);
    expect(selectRoutes(all, { routes: ["/don/:id"], groups: [], all: false }).map((r) => r.url)).toEqual([
      `/don/${QA_ID}`,
    ]);
    const group = selectRoutes(all, { routes: [], groups: ["cod"], all: false });
    expect(group.map((r) => r.path)).toEqual([
      "/cod/statements",
      "/cod/discrepancies",
      "/cod/overdue",
      "/cod/statements/:id",
    ]);
    expect(selectRoutes(all, { routes: [], groups: [], all: true })).toHaveLength(all.length);
  });

  it("--route giữ phần ?… của đường (hộp chi tiết trên danh sách, Task 714), :x thay bằng mã giả", () => {
    expect(selectRoutes(all, { routes: ["/khach?khach=:id"], groups: [], all: false })).toEqual([
      { path: "/khach", url: `/khach?khach=${QA_ID}`, group: "khach" },
    ]);
  });

  it("route hay nhóm không có: ném lỗi nêu tên (không lặng lẽ kiểm 0 trang)", () => {
    expect(() => selectRoutes(all, { routes: ["/khong-co"], groups: [], all: false })).toThrow(/\/khong-co/u);
    expect(() => selectRoutes(all, { routes: [], groups: ["khong-co"], all: false })).toThrow(/khong-co/u);
    expect(() => selectRoutes(all, { routes: [], groups: [], all: false })).toThrow(/--route/u);
  });
});

describe("route khung (Task 663)", () => {
  it("có trang Tất cả cài đặt /cai-dat (khai ở router, không ở route.tsx)", () => {
    const all = listRoutes(screensDir);
    expect(all.find((r) => r.path === "/cai-dat")?.group).toBe("shell");
  });
});
