// Màn Báo cáo tự đăng ký đúng đường, quyền, chỗ trên menu.
// Nhóm "Báo cáo" đứng giữa "Kho" và "Hệ thống" (quyết định thay chủ shop 27/11, ghi-chu.md).
import { describe, expect, it } from "vitest";
import type { Grant } from "../../api";
import { NAV_GROUPS, canSee, navSections } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

function grantsOf(...names: string[]): Grant[] {
  return names.map((permission) => ({ permission, scope: { type: "all", id: "shop" } }));
}

const TABS = [
  "/bao-cao/don",
  "/bao-cao/ban-chay",
  "/bao-cao/van-chuyen",
  "/bao-cao/chiet-khau",
  "/bao-cao/ton-kho",
  "/bao-cao/tep-xuat",
];

describe("route.tsx của màn Báo cáo", () => {
  it("khai đúng path, nhãn, nhóm Báo cáo, quyền, trang ẩn, also, order", () => {
    expect(routeRows(screens)).toEqual([
      ["/bao-cao/tong-quan", "Tổng quan", "Báo cáo", "report.sales.read", false, [], 10],
      ["/bao-cao", "Báo cáo", "Báo cáo", "report.sales.read", false, TABS, 20],
      ["/bao-cao/don", "Báo cáo đơn", "Báo cáo", "report.sales.read", true, [], 21],
      ["/bao-cao/van-chuyen", "Hãng vận chuyển", "Báo cáo", "report.sales.read", true, [], 30],
      ["/bao-cao/chiet-khau", "Chiết khấu", "Báo cáo", "report.sales.read", true, [], 35],
      ["/bao-cao/ban-chay", "Bán chạy", "Báo cáo", "report.sales.read", true, [], 40],
      ["/bao-cao/ton-kho", "Tồn và xuất nhập tồn", "Báo cáo", "report.inventory.read", true, [], 50],
      ["/bao-cao/tep-xuat", "Tệp xuất", "Báo cáo", "report.sales.read", true, [], 60],
    ]);
  });

  it("Tệp xuất: vai kho (chỉ report.inventory.read) cũng thấy, vai không có quyền báo cáo thì không (Task 519)", () => {
    const files = screens.find((s) => s.path === "/bao-cao/tep-xuat");
    if (files === undefined) throw new Error("thiếu màn");
    expect(files.orPermissions).toEqual(["report.inventory.read"]);
    expect(canSee(grantsOf("report.inventory.read"), files)).toBe(true);
    expect(canSee(grantsOf("report.sales.read"), files)).toBe(true);
    expect(canSee(grantsOf("customer.export"), files)).toBe(false);
    // HV21: chỉ một mục "Báo cáo" trên menu (Tệp xuất là nút ở góc trang), vai kho vẫn thấy mục đó, cùng Tổng quan.
    expect(navSections(screens, grantsOf("report.inventory.read")).flatMap((g) => g.items.map((i) => i.label))).toEqual(
      ["Tổng quan", "Báo cáo"],
    );
    expect(files.hidden).toBe(true);
  });

  it("nhóm Báo cáo nằm giữa Kho và Hệ thống", () => {
    expect(NAV_GROUPS.indexOf("Báo cáo")).toBe(NAV_GROUPS.indexOf("Kho") + 1);
    expect(NAV_GROUPS.indexOf("Hệ thống")).toBe(NAV_GROUPS.indexOf("Báo cáo") + 1);
  });

  it("Tổng quan mở cho quyền xem doanh số, đọc đơn hoặc xem tồn", () => {
    const overview = screens.find((s) => s.path === "/bao-cao/tong-quan");
    const stock = screens.find((s) => s.path === "/bao-cao/ton-kho");
    if (overview === undefined || stock === undefined) throw new Error("thiếu màn");
    for (const path of ["/bao-cao/don", "/bao-cao/van-chuyen", "/bao-cao/ban-chay"]) {
      const s = screens.find((x) => x.path === path);
      if (s === undefined) throw new Error(`thiếu màn ${path}`);
      expect(canSee(grantsOf("report.sales.read"), s)).toBe(true);
      expect(canSee(grantsOf("report.inventory.read"), s)).toBe(false);
    }
    expect(canSee(grantsOf("report.sales.read"), overview)).toBe(true);
    // Mỗi khối ẩn theo quyền của nó, nên người chỉ xem tồn vẫn vào được và chỉ thấy khối Tồn kho.
    expect(canSee(grantsOf("report.inventory.read"), overview)).toBe(true);
    // HV12/HV13: vai chỉ đọc đơn vào được Tổng quan (chỉ thấy "Việc cần làm ngay"), vai không có quyền nào thì không.
    expect(canSee(grantsOf("order.read"), overview)).toBe(true);
    expect(canSee(grantsOf("customer.export"), overview)).toBe(false);
    expect(canSee(grantsOf("report.inventory.read"), stock)).toBe(true);
    expect(navSections(screens, grantsOf("report.sales.read")).map((s) => s.group)).toEqual(["Báo cáo"]);
    expect(navSections(screens, grantsOf("report.sales.read"))[0]?.items.map((i) => i.label)).toEqual([
      "Tổng quan",
      "Báo cáo",
    ]);
    expect(navSections(screens, [])).toEqual([]);
  });
});
