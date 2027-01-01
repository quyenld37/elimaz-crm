// Menu của khung.
import { describe, expect, it } from "vitest";
import type { Grant } from "../api";
import { buildMenu, homePath, isSettingsPath, LOCKED, menuItemFor, type MenuItem } from "./menu";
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
  scr("/live", "Live", "Hộp chat", "p", { hidden: true }),
  scr("/live/thieu-dia-chi", "Đã chốt, thiếu địa chỉ", "Hộp chat", "p", { hidden: true }),
  scr("/don", "Danh sách đơn", "Đơn hàng"),
  scr("/don/tra-hang", "Trả hàng", "Đơn hàng"),
  scr("/don/trung", "Đơn trùng", "Đơn hàng", "p", { hidden: true }),
  scr("/don/moi", "Lên đơn", "Đơn hàng"),
  scr("/cai-dat/don", "Cài đặt đơn", "Đơn hàng"),
  scr("/ops/callbacks", "Cần gọi lại", "Vận chuyển", "p", { hidden: true }),
  scr("/ops/stuck", "Đơn kẹt", "Vận chuyển", "p", { hidden: true }),
  scr("/settings/carriers", "Kết nối vận chuyển", "Vận chuyển"),
  scr("/cod/statements", "Đối soát COD", "Tiền", "p", { hidden: true }),
  scr("/san-pham", "Danh sách sản phẩm", "Sản phẩm"),
  scr("/san-pham/danh-muc", "Danh mục", "Sản phẩm"),
  scr("/san-pham/thuoc-tinh", "Thuộc tính", "Sản phẩm"),
  scr("/san-pham/:id", "Sửa mẫu", "Sản phẩm", "p", { hidden: true }),
  scr("/nhap-excel", "Nhập Excel", "Sản phẩm", "p", { hidden: true }),
  scr("/kho/phieu", "Xuất nhập kho", "Kho", "inventory.read"),
  scr("/kho/kiem-kho", "Kiểm kho", "Kho", "inventory.stocktake"),
  scr("/kho/ton", "Tồn kho", "Kho", "p", { hidden: true }),
  scr("/kho/nha-cung-cap", "Nhà cung cấp", "Kho", "p", { hidden: true }),
  scr("/kho/hang-hoan-cu", "Hàng hoàn đơn cũ", "Kho", "p", { hidden: true }),
  scr("/warehouse/returns/receive", "Nhận hàng hoàn", "Kho", "p", { hidden: true }),
  scr("/khach", "Danh sách khách hàng", "Khách hàng"),
  scr("/website", "Website", "Website"),
  scr("/website/:code/:block?", "Website", "Website", "p", { hidden: true }),
  scr("/bao-cao/tong-quan", "Tổng quan", "Báo cáo"),
  scr("/bao-cao/don", "Báo cáo đơn", "Báo cáo"),
  scr("/suc-khoe", "Sức khỏe hệ thống", "Hệ thống"),
  scr("/nhan-vien", "Nhân viên", "Quản trị"),
];
const ALL_GRANTS = [...new Set(SCREENS.map((s) => s.permission))].map(grant);

const keys = (items: MenuItem[]) => items.map((i) => i.key);
const flat = (sections: ReturnType<typeof buildMenu>) => sections.flatMap((s) => s.items);

describe("buildMenu", () => {
  it("bốn khu: không tiêu đề, Hàng hóa, Khách và bán, Tiền và số liệu, rồi Cài đặt", () => {
    const sections = buildMenu(SCREENS, ALL_GRANTS);
    expect(sections.map((s) => s.title)).toEqual([undefined, "Hàng hóa", "Khách và bán", "Tiền và số liệu", undefined]);
    expect(keys(sections[0]?.items ?? [])).toEqual(["home", "chat", "orders", "live"]);
    expect(keys(sections[1]?.items ?? [])).toEqual(["products", "stock"]);
    expect(keys(sections[2]?.items ?? [])).toEqual(["customers", "website", "channels"]);
    expect(keys(sections[3]?.items ?? [])).toEqual(["cod", "reports"]);
    expect(keys(sections[4]?.items ?? [])).toEqual(["settings"]);
  });

  it("không còn mục Giao hàng; Tiền → Tiền COD; có mục Kênh bán", () => {
    const items = flat(buildMenu(SCREENS, ALL_GRANTS));
    expect(items.some((i) => (i.key as string) === "delivery")).toBe(false);
    expect(items.find((i) => i.key === "cod")?.label).toBe("Tiền COD");
    expect(items.find((i) => i.key === "channels")?.label).toBe("Kênh bán");
  });

  it("mục chỉ có dòng khóa: không có đường để bấm, dòng khóa đúng chữ và thứ tự", () => {
    const items = flat(buildMenu(SCREENS, ALL_GRANTS));
    for (const k of ["cod", "channels"] as const) {
      const item = items.find((i) => i.key === k);
      expect(item?.path).toBeNull();
      expect(item?.children).toEqual([]);
      expect(item?.locked).toEqual(LOCKED[k]);
    }
    expect(items.find((i) => i.key === "orders")?.locked[0]?.items).toEqual([
      "Chờ duyệt gửi",
      "Chờ gửi vận chuyển",
      "Đóng gói",
      "Biên bản bàn giao",
      "Đơn trùng",
      "Khiếu nại",
    ]);
    expect(items.find((i) => i.key === "channels")?.locked.map((g) => g.title)).toEqual(["Cửa hàng", "Sàn TMĐT"]);
  });

  it("Kênh bán, Cửa hàng: Bán lẻ là màn thật đứng đầu, các dòng còn lại khóa; Sàn TMĐT khóa hết", () => {
    const list = [...SCREENS, scr("/kenh-ban/ban-le/moi", "Bán lẻ", "Kênh bán", "pos.sell")];
    const item = flat(buildMenu(list, [...ALL_GRANTS, grant("pos.sell")])).find((i) => i.key === "channels");
    expect(item?.path).toBe("/kenh-ban/ban-le/moi");
    expect(item?.children.map((c) => c.label)).toEqual(["Bán lẻ"]);
    expect(item?.locked.map((g) => g.title)).toEqual(["Cửa hàng", "Sàn TMĐT"]);
    expect(item?.locked[0]?.items.map((x) => (typeof x === "string" ? x : `mở:${x.path}`))).toEqual([
      "mở:/kenh-ban/ban-le/moi",
      "Tìm hóa đơn",
      "Trả hàng",
      "Hóa đơn điện tử",
      "Hóa đơn nháp",
      "Bán sỉ",
      "Nợ quà tặng",
    ]);
    expect(item?.locked[1]?.items).toEqual(["Shopee", "Tiktok", "Lazada", "Tiki", "Facebook Shop"]);
  });

  it("Kênh bán: thiếu quyền Bán tại quầy thì không thấy nhóm Cửa hàng; nhân viên không còn gì thì ẩn cả mục", () => {
    const list = [...SCREENS, scr("/kenh-ban/ban-le/moi", "Bán lẻ", "Kênh bán", "pos.sell")];
    const owner = flat(buildMenu(list, ALL_GRANTS, true)).find((i) => i.key === "channels");
    expect(owner?.path).toBeNull();
    expect(owner?.locked.map((g) => g.title)).toEqual(["Sàn TMĐT"]);
    expect(flat(buildMenu(list, ALL_GRANTS, false)).some((i) => i.key === "channels")).toBe(false);
    const staff = flat(buildMenu(list, [grant("pos.sell")], false)).find((i) => i.key === "channels");
    expect(staff?.children.map((c) => c.path)).toEqual(["/kenh-ban/ban-le/moi"]);
  });

  it("Sản phẩm: ba mục bấm được đúng thứ tự, Nhập Excel không hiện; sáu dòng khóa không tiêu đề, đúng thứ tự", () => {
    const products = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "products");
    expect(products?.path).toBe("/san-pham");
    expect(products?.children.map((c) => c.label)).toEqual(["Danh sách sản phẩm", "Danh mục", "Thuộc tính"]);
    expect(products?.children.map((c) => c.path)).not.toContain("/nhap-excel");
    expect(products?.locked).toEqual([
      {
        items: ["Tồn kho", "In mã vạch", "Nhà cung cấp", "Thương hiệu", "Thời gian lưu kho", "Lô sản phẩm"],
      },
    ]);
  });

  it("thiếu order.read thì không thấy mục Đơn hàng", () => {
    const list = [
      scr("/don", "Danh sách đơn", "Đơn hàng", "order.read"),
      scr("/kho/ton", "Tồn kho", "Kho", "inventory.read"),
    ];
    expect(flat(buildMenu(list, [grant("inventory.read")])).some((i) => i.key === "orders")).toBe(false);
    expect(flat(buildMenu(list, [grant("order.read")])).some((i) => i.key === "orders")).toBe(true);
  });

  it("Khuyến mãi: Coupon rồi tới các dòng khóa; thiếu promotion.read thì không thấy cả mục", () => {
    const list = [
      scr("/ma-giam-gia", "Coupon", "Khuyến mãi", "promotion.read"),
      scr("/kho/ton", "Tồn kho", "Kho", "inventory.read"),
    ];
    const promo = flat(buildMenu(list, [grant("promotion.read")])).find((i) => i.key === "promo");
    expect(promo?.children.map((c) => c.label)).toEqual(["Coupon"]);
    expect(promo?.locked[0]?.items).toEqual(["Bảng giá", "Chiết khấu", "Quà tặng", "Đổi điểm", "Hoa hồng bán hàng"]);
    expect(flat(buildMenu(list, [grant("inventory.read")])).some((i) => i.key === "promo")).toBe(false);
  });

  it("Khách hàng: một mục con Danh sách khách hàng đứng đầu; dòng khóa đúng chữ và thứ tự, không có Góp ý bấm được", () => {
    const item = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "customers");
    expect(item?.path).toBe("/khach");
    expect(item?.children.map((c) => c.label)).toEqual(["Danh sách khách hàng"]);
    expect(item?.locked.map((g) => g.items)).toEqual([
      ["Nhóm khách hàng", "Thẻ khách hàng", "Hình thức chăm sóc", "Góp ý từ website"],
    ]);
    expect(item?.children.some((c) => c.path.endsWith("gop-y"))).toBe(false);
  });

  it("HV10: Lên đơn không có trên menu", () => {
    const children = flat(buildMenu(SCREENS, ALL_GRANTS)).flatMap((i) => i.children.map((c) => c.path));
    expect(children).not.toContain("/don/moi");
  });

  it("HV7: mục có nhiều màn con thì mở xuống; Đơn hàng còn danh sách và trả hàng", () => {
    const orders = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "orders");
    expect(orders?.children.map((c) => c.label)).toEqual(["Danh sách đơn", "Trả hàng"]);
    expect(orders?.path).toBe("/don");
  });

  it("Đơn hàng: Lịch sử sửa xóa đứng cuối, dưới cả dòng khóa; thiếu quyền xem thì chỉ mất dòng đó", () => {
    const list = [...SCREENS, scr("/don/lich-su-sua-xoa", "Lịch sử sửa xóa", "Đơn hàng", "order.deleted.read")];
    const rows = (grants: Grant[]) =>
      flat(buildMenu(list, grants))
        .find((i) => i.key === "orders")
        ?.locked.flatMap((g) => g.items.map((x) => (typeof x === "string" ? x : `mở:${x.path}`)));
    expect(rows([...ALL_GRANTS, grant("order.deleted.read")])?.at(-1)).toBe("mở:/don/lich-su-sua-xoa");
    expect(rows(ALL_GRANTS)?.at(-1)).toBe("Khiếu nại");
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
      ["/cai-dat/don", "/nhan-vien", "/settings/carriers", "/settings/channels", "/suc-khoe"].sort(),
    );
    const chat = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "chat");
    expect(chat?.children.map((c) => c.path)).toEqual(["/inbox"]);
  });

  it("Khách hàng: không vào được màn nào thì ẩn cả mục, kể cả các dòng khóa", () => {
    const list = [scr("/khach", "Danh sách khách hàng", "Khách hàng", "customer.read")];
    expect(flat(buildMenu(list, [])).some((i) => i.key === "customers")).toBe(false);
    const own = flat(buildMenu(list, [grant("customer.read")])).find((i) => i.key === "customers");
    expect(own?.locked).toEqual(LOCKED.customers);
  });

  it("Website: một mục, không dòng khóa; không vào được màn nào thì ẩn", () => {
    const item = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "website");
    expect(item?.path).toBe("/website");
    expect(item?.children.map((c) => c.path)).toEqual(["/website"]);
    expect(item?.locked).toEqual([]);
    expect(flat(buildMenu(SCREENS, [], true)).some((i) => i.key === "website")).toBe(false);
  });

  it("Tổng quan luôn hiện, kể cả khi thiếu quyền xem số liệu", () => {
    const home = flat(buildMenu(SCREENS, [])).find((i) => i.key === "home");
    expect(home?.path).toBe("/bao-cao/tong-quan");
    expect(home?.children).toEqual([]);
  });

  it("tài khoản không phải chủ: mục toàn dòng khóa ẩn; chỉ có quyền in thì menu chỉ còn Tổng quan", () => {
    const only = [grant("fulfillment.print")];
    expect(keys(flat(buildMenu(SCREENS, only, false)))).toEqual(["home"]);
    // Chủ, hoặc máy chủ chưa trả isOwner: giữ các mục khóa.
    for (const owner of [true, undefined]) {
      expect(keys(flat(buildMenu(SCREENS, only, owner)))).toEqual([
        "home",
        "live",
        "products",
        "stock",
        "channels",
        "cod",
      ]);
    }
  });

  it("chỉ mục có quyền; không quyền nào thì không mục nào, kể cả Cài đặt", () => {
    // Tổng quan luôn hiện như Nhanh; các mục còn lại không có đường để bấm.
    const none = flat(buildMenu(SCREENS, []));
    expect(none.every((i) => i.children.length === 0)).toBe(true);
    expect(none.filter((i) => i.path !== null).map((i) => i.key)).toEqual(["home"]);
    const only = buildMenu(SCREENS, [grant("p")]);
    expect(flat(only).length).toBeGreaterThan(0);
    // Kho hàng có dòng khóa nên vẫn hiện, không có màn con nào để bấm.
    const sections = buildMenu(
      [scr("/kho/ton", "Tồn kho", "Kho", "inventory.read", { hidden: true })],
      [grant("inventory.read")],
    );
    const stock = flat(sections).find((i) => i.key === "stock");
    expect(stock?.children).toEqual([]);
    expect(stock?.path).toBeNull();
  });

  it("Kho hàng: bấm mở Xuất nhập kho; hai mục bấm được, dòng khóa đúng chữ và thứ tự; đường cũ không có trên menu", () => {
    const stock = flat(buildMenu(SCREENS, ALL_GRANTS)).find((i) => i.key === "stock");
    expect(stock?.label).toBe("Kho hàng");
    expect(stock?.path).toBe("/kho/phieu");
    expect(stock?.children.map((c) => c.label)).toEqual(["Xuất nhập kho", "Kiểm kho"]);
    expect(stock?.children.map((c) => c.path)).toEqual(["/kho/phieu", "/kho/kiem-kho"]);
    expect(stock?.locked).toEqual([
      {
        items: [
          "Chuyển kho",
          "Hạn mức tồn kho",
          "Dự báo nhập hàng",
          "Hàng lỗi",
          "Hàng giữ quá lâu",
          "Vị trí sản phẩm",
          "Phiếu nháp",
          "Tồn tổng công ty",
          "Hàng hoàn của đơn cũ",
          "Tồn đầu kỳ",
          "Lịch sử sửa xóa",
        ],
      },
    ]);
  });

  it("màn ẩn không có trên menu; màn thuộc nhóm lạ vẫn có chỗ (Hệ thống, Quản trị → Cài đặt)", () => {
    const list = [
      scr("/nhan-vien/:id/quyen", "Nhân viên", "Quản trị", "p", { hidden: true }),
      scr("/vai-tro", "Vai trò", "Quản trị"),
    ];
    const settings = flat(buildMenu(list, [grant("p")])).find((i) => i.key === "settings");
    expect(settings?.children.map((c) => c.path)).toEqual(["/vai-tro"]);
  });
});

describe("menuItemFor, isSettingsPath", () => {
  it("nhận đúng đường cài đặt", () => {
    for (const p of ["/settings/inbox", "/cai-dat/don", "/cai-dat"]) {
      expect(isSettingsPath(p)).toBe(true);
    }
    for (const p of ["/website", "/website/elimaz/keys", "/don", "/settings"]) expect(isSettingsPath(p)).toBe(false);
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
    // Kho hàng (inventory.read) là mục đầu còn màn con được thấy: mở Xuất nhập kho.
    expect(homePath(SCREENS, g)).toBe("/kho/phieu");
    expect(homePath([scr("/inbox", "Hộp chat", "Hộp chat", "inbox.read")], [grant("inbox.read")])).toBe("/inbox");
    // Mục Tổng quan vẫn hiện trên menu nhưng không phải trang mở đầu của người không được xem.
    const list = [
      ...SCREENS.filter((s) => s.path === "/bao-cao/tong-quan"),
      scr("/inbox", "Hộp chat", "Hộp chat", "i"),
    ];
    expect(homePath(list, [grant("i")])).toBe("/inbox");
  });
});
