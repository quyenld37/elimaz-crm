// Các màn bán tại quầy tự đăng ký đúng đường, quyền, chỗ trên menu.
import { expect, it } from "vitest";
import { buildMenu } from "../../app/menu";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

const grants = (...permissions: string[]) =>
  permissions.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }));

it("khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/kenh-ban/tim-hoa-don", "Tìm hóa đơn", "Kênh bán", "pos.sell", false, [], 10],
    ["/kenh-ban/ban-le", "Bán lẻ", "Kênh bán", "pos.sell", false, ["/kenh-ban/ban-le/moi"], 30],
    ["/kenh-ban/ban-le/moi", "Lập hóa đơn bán lẻ", "Kênh bán", "pos.sell", true, [], 31],
    ["/kenh-ban/tra-hang", "Trả hàng", "Kênh bán", "pos.return", false, [], 60],
    ["/bao-cao/ket-ca", "Báo cáo kết ca", "Báo cáo", "pos.shift", true, [], 56],
  ]);
});

it("Báo cáo kết ca cần quyền Kết ca, không theo báo cáo Doanh thu", () => {
  const report = screens.filter((s) => s.group === "Báo cáo");
  expect(report.filter((s) => canSee(grants("report.revenue.read", "report.sales.read", "pos.sell"), s))).toEqual([]);
  expect(report.filter((s) => canSee(grants("pos.shift"), s))).toHaveLength(1);
});

it("thiếu quyền Bán tại quầy thì không thấy màn nào của Cửa hàng; Trả hàng cần thêm quyền trả hàng", () => {
  const store = screens.filter((s) => s.group === "Kênh bán");
  expect(store.filter((s) => canSee(grants("order.create", "order.return", "pos.return", "pos.shift"), s))).toEqual([]);
  expect(store.filter((s) => canSee(grants("pos.sell"), s)).map((s) => s.label)).toEqual([
    "Tìm hóa đơn",
    "Bán lẻ",
    "Lập hóa đơn bán lẻ",
  ]);
  expect(store.every((s) => canSee(grants("pos.sell", "pos.return"), s))).toBe(true);
});

it("menu Cửa hàng: Tìm hóa đơn, Bán lẻ, Trả hàng là màn thật đúng chỗ của Nhanh; Bán lẻ mở danh sách hóa đơn", () => {
  const menu = buildMenu(screens, grants("pos.sell", "pos.return"), true).flatMap((s) => s.items);
  const store = menu.find((i) => i.key === "channels")?.locked.find((g) => g.title === "Cửa hàng");
  expect(store?.items.map((x) => (typeof x === "string" ? x : `mở:${x.path}`))).toEqual([
    "mở:/kenh-ban/tim-hoa-don",
    "Hóa đơn nháp",
    "mở:/kenh-ban/ban-le",
    "Bán sỉ",
    "Hóa đơn điện tử",
    "mở:/kenh-ban/tra-hang",
    "Nợ quà tặng",
  ]);
});

it("thiếu quyền Bán tại quầy: menu không có nhóm Cửa hàng", () => {
  const menu = buildMenu(screens, grants("order.create", "pos.return", "pos.shift"), true).flatMap((s) => s.items);
  expect(menu.find((i) => i.key === "channels")?.locked.map((g) => g.title)).toEqual(["Sàn TMĐT"]);
});
