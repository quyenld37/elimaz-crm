// Menu 12 mục của khung (K1, Task 577; HV7, HV8, HV10, HV13 của docs/mockups/ux-2911/man-chinh.html).
import { describe, expect, it } from "vitest";
import type { Grant } from "../api";
import { buildMenu, homePath, isSettingsPath, menuItemFor, type MenuItem } from "./menu";
import type { NavGroup, Screen } from "./nav";

const all = { type: "all" as const, id: "" };
const grant = (permission: string): Grant => ({ permission, scope: all });
const scr = (path: string, label: string, group: NavGroup, permission = "p", extra: Partial<Screen> = {}): Screen => ({
  path,
  label,
  group,
  permission,
  element: null,
  ...extra,
});

const SCREENS: Screen[] = [
  scr("/inbox", "Hộp chat", "Hộp chat"),
  scr("/settings/channels", "Kênh kết nối", "Hộp chat"),
  scr("/live", "Live", "Hộp chat"),
  scr("/live/thieu-dia-chi", "Đã chốt, thiếu địa chỉ", "Hộp chat"),
  scr("/don", "Danh sách đơn", "Đơn hàng"),
  scr("/don/trung", "Đơn trùng", "Đơn hàng"),
  scr("/don/moi", "Lên đơn", "Đơn hàng"),
  scr("/cai-dat/don", "Cài đặt đơn", "Đơn hàng"),
  scr("/ops/callbacks", "Cần gọi lại", "Vận chuyển"),
  scr("/ops/stuck", "Đơn kẹt", "Vận chuyển"),
  scr("/settings/carriers", "Kết nối vận chuyển", "Vận chuyển"),
  scr("/cod/statements", "Đối soát COD", "Tiền"),
  scr("/san-pham", "Danh sách sản phẩm", "Sản phẩm"),
  scr("/kho/ton", "Tồn kho", "Kho"),
  scr("/khach", "Khách hàng", "Khách hàng"),
  scr("/website/banner", "Banner trang chủ", "Website"),
  scr("/website/khoa-dich-vu", "Khóa dịch vụ", "Website"),
  scr("/bao-cao/tong-quan", "Tổng quan", "Báo cáo"),
  scr("/bao-cao/don", "Báo cáo đơn", "Báo cáo"),
  scr("/suc-khoe", "Sức khỏe hệ thống", "Hệ thống"),
  scr("/nhan-vien", "Nhân viên", "Quản trị"),
];
const ALL_GRANTS = [...new Set(SCREENS.map((s) => s.permission))].map(grant);

const keys = (items: MenuItem[]) => items.map((i) => i.key);
const flat = (sections: ReturnType<typeof buildMenu>) => sections.flatMap((s) => s.items);

describe("buildMenu", () => {
  it("bốn khu theo mockup: không tiêu đề, Hàng hóa, Khách và bán, Tiền và số liệu, rồi Cài đặt", () => {
    const sections = buildMenu(SCREENS, ALL_GRANTS);
    expect(sections.map((s) => s.title)).toEqual([undefined, "Hàng hóa", "Khách và bán", "Tiền và số liệu", undefined]);
    expect(keys(sections[0]?.items ?? [])).toEqual(["home", "chat", "orders", "delivery", "live"]);
    expect(keys(sections[1]?.items ?? [])).toEqual(["products", "stock"]);
    expect(keys(sections[2]?.items ?? [])).toEqual(["customers", "website"]);
    expect(keys(sections[3]?.items ?? [])).toEqual(["cod", "reports"]);
    expect(keys(sections[4]?.items ?? [])).toEqual(["settings"]);
  });

  it("đổi tên theo mockup: Vận chuyển → Giao hàng, Tiền → Tiền COD", () => {
    const items = flat(buildMenu(SCREENS, ALL_GRANTS));
    expect(items.find((i) => i.key === "delivery")?.label).toBe("Giao hàng");
    expect(items.find((i) => i.key === "cod")?.label).toBe("Tiền COD");
  });

  it("HV10: Lên đơn không có trên menu", () => {
    const children = flat(buildMenu(SCREENS, ALL_GRANTS)).flatMap((i) => i.children.map((c) => c.path));
    expect(children).not.toContain("/don/moi");
  });

  it("HV7: mục có nhiều màn con thì mở xuống; Đơn hàng chỉ còn danh sách và đơn trùng", () => {
    const orders = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "orders");
    expect(orders?.children.map((c) => c.label)).toEqual(["Danh sách đơn", "Đơn trùng"]);
    expect(orders?.path).toBe("/don");
    const delivery = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "delivery");
    expect(delivery?.children.map((c) => c.path)).toEqual(["/ops/callbacks", "/ops/stuck"]);
  });

  it("Tổng quan là màn /bao-cao/tong-quan, không lẫn trong Báo cáo", () => {
    const items = flat(buildMenu(SCREENS, ALL_GRANTS));
    expect(items.find((i) => i.key === "home")?.path).toBe("/bao-cao/tong-quan");
    expect(items.find((i) => i.key === "reports")?.children.map((c) => c.path)).toEqual(["/bao-cao/don"]);
  });

  it("HV8: mọi cài đặt gom vào mục Cài đặt, đường dẫn đến trang /cai-dat", () => {
    const settings = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "settings");
    expect(settings?.path).toBe("/cai-dat");
    expect(settings?.children.map((c) => c.path).sort()).toEqual(
      [
        "/cai-dat/don",
        "/nhan-vien",
        "/settings/carriers",
        "/settings/channels",
        "/suc-khoe",
        "/website/khoa-dich-vu",
      ].sort(),
    );
    const chat = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "chat");
    expect(chat?.children.map((c) => c.path)).toEqual(["/inbox"]);
  });

  it("chỉ mục có quyền; không quyền nào thì không mục nào, kể cả Cài đặt", () => {
    expect(buildMenu(SCREENS, [])).toEqual([]);
    const only = buildMenu(SCREENS, [grant("p")]);
    expect(flat(only).length).toBeGreaterThan(0);
    const sections = buildMenu([scr("/kho/ton", "Tồn kho", "Kho", "inventory.read")], [grant("inventory.read")]);
    expect(sections.map((s) => s.title)).toEqual(["Hàng hóa"]);
    expect(keys(flat(sections))).toEqual(["stock"]);
  });

  it("màn ẩn không có trên menu; màn thuộc nhóm lạ vẫn có chỗ (Hệ thống, Quản trị → Cài đặt)", () => {
    const list = [
      scr("/nhan-vien/:id/quyen", "Nhân viên", "Quản trị", "p", { hidden: true }),
      scr("/vai-tro", "Vai trò", "Quản trị"),
    ];
    const settings = flat(buildMenu(list, [grant("p")]))[0];
    expect(settings?.children.map((c) => c.path)).toEqual(["/vai-tro"]);
  });
});

describe("menuItemFor, isSettingsPath", () => {
  it("nhận đúng đường cài đặt", () => {
    for (const p of ["/settings/inbox", "/cai-dat/don", "/website/khoa-dich-vu", "/cai-dat"]) {
      expect(isSettingsPath(p)).toBe(true);
    }
    for (const p of ["/website/banner", "/don", "/settings"]) expect(isSettingsPath(p)).toBe(false);
  });
  it("màn không có mục: Lên đơn → null", () => {
    expect(menuItemFor(scr("/don/moi", "Lên đơn", "Đơn hàng"))).toBeNull();
    expect(menuItemFor(scr("/live", "Live", "Hộp chat"))).toBe("live");
  });
});

describe("homePath (HV13)", () => {
  it("có Tổng quan thì về Tổng quan", () => {
    expect(homePath(SCREENS, ALL_GRANTS)).toBe("/bao-cao/tong-quan");
  });
  it("không có quyền Tổng quan thì mục đầu tiên của menu", () => {
    const g = ALL_GRANTS.filter((x) => x.permission !== "p");
    expect(homePath(SCREENS, g)).toBeUndefined();
    expect(homePath([scr("/inbox", "Hộp chat", "Hộp chat", "inbox.read")], [grant("inbox.read")])).toBe("/inbox");
  });
});
