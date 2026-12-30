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

const PAGES = [
  "/bao-cao/doanh-thu",
  "/bao-cao/trang-thai",
  "/bao-cao/kenh-ban",
  "/bao-cao/ban-chay",
  "/bao-cao/ton-kho",
  "/bao-cao/so-ke-toan",
  "/bao-cao/don",
  "/bao-cao/van-chuyen",
  "/bao-cao/chiet-khau",
  "/bao-cao/tep-xuat",
  "/bao-cao/ket-ca",
];

describe("route.tsx của màn Báo cáo", () => {
  it("khai đúng path, nhãn, nhóm Báo cáo, quyền, trang ẩn, also, order", () => {
    const sales = "report.sales.read";
    expect(routeRows(screens)).toEqual([
      ["/bao-cao/tong-quan", "Tổng quan", "Báo cáo", sales, false, [], 10],
      ["/bao-cao", "Báo cáo", "Báo cáo", sales, false, PAGES, 20],
      ["/bao-cao/doanh-thu", "Doanh thu theo thời gian", "Báo cáo", "report.revenue.read", true, [], 21],
      ["/bao-cao/trang-thai", "Đơn hàng theo trạng thái", "Báo cáo", "report.order_status.read", true, [], 22],
      ["/bao-cao/kenh-ban", "Đơn hàng theo kênh bán và nguồn", "Báo cáo", "report.channel.read", true, [], 23],
      ["/bao-cao/ban-chay", "Sản phẩm bán chạy", "Báo cáo", "report.best_sellers.read", true, [], 40],
      ["/bao-cao/ton-kho", "Tồn kho theo sản phẩm", "Báo cáo", "report.inventory.read", true, [], 50],
      ["/bao-cao/so-ke-toan", "Sổ kế toán", "Báo cáo", "report.revenue.read", true, [], 55],
      ["/bao-cao/don", "Báo cáo", "Báo cáo", sales, true, [], 60],
      ["/bao-cao/van-chuyen", "Báo cáo", "Báo cáo", sales, true, [], 61],
      ["/bao-cao/chiet-khau", "Báo cáo", "Báo cáo", sales, true, [], 62],
      ["/bao-cao/tep-xuat", "Báo cáo", "Báo cáo", sales, true, [], 63],
    ]);
  });

  it("vai kho (chỉ report.inventory.read) vào được trang danh sách và đường Tệp xuất cũ", () => {
    for (const path of ["/bao-cao", "/bao-cao/tep-xuat"]) {
      const s = screens.find((x) => x.path === path);
      if (s === undefined) throw new Error(`thiếu màn ${path}`);
      expect(canSee(grantsOf("report.inventory.read"), s)).toBe(true);
      expect(canSee(grantsOf("report.sales.read"), s)).toBe(true);
      expect(canSee(grantsOf("customer.export"), s)).toBe(false);
    }
    // HV21: chỉ một mục "Báo cáo" trên menu.
    expect(navSections(screens, grantsOf("report.inventory.read")).flatMap((g) => g.items.map((i) => i.label))).toEqual(
      ["Tổng quan", "Báo cáo"],
    );
  });

  it("chỉ có quyền Kết ca: vào được trang danh sách báo cáo để mở Báo cáo kết ca", () => {
    const index = screens.find((s) => s.path === "/bao-cao");
    expect(index !== undefined && canSee(grantsOf("pos.shift"), index)).toBe(true);
  });

  it("nhóm Báo cáo nằm giữa Kho và Hệ thống", () => {
    expect(NAV_GROUPS.indexOf("Báo cáo")).toBe(NAV_GROUPS.indexOf("Kho") + 1);
    expect(NAV_GROUPS.indexOf("Hệ thống")).toBe(NAV_GROUPS.indexOf("Báo cáo") + 1);
  });

  it("Tổng quan mở cho quyền xem doanh số, đọc đơn hoặc xem tồn", () => {
    const overview = screens.find((s) => s.path === "/bao-cao/tong-quan");
    const stock = screens.find((s) => s.path === "/bao-cao/ton-kho");
    if (overview === undefined || stock === undefined) throw new Error("thiếu màn");
    for (const [path, key] of [
      ["/bao-cao/doanh-thu", "report.revenue.read"],
      ["/bao-cao/trang-thai", "report.order_status.read"],
      ["/bao-cao/kenh-ban", "report.channel.read"],
      ["/bao-cao/kenh-ban", "report.source.read"],
      ["/bao-cao/ban-chay", "report.best_sellers.read"],
    ] as const) {
      const s = screens.find((x) => x.path === path);
      if (s === undefined) throw new Error(`thiếu màn ${path}`);
      expect(canSee(grantsOf("report.sales.read", key), s)).toBe(true);
      expect(canSee(grantsOf("report.sales.read"), s)).toBe(false);
      expect(canSee(grantsOf(key), s)).toBe(false);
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
