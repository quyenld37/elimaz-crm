// Menu của khung.
// Mỗi màn vẫn tự khai `group` và `path` trong route.tsx (src/app/loadScreens.ts); bảng ở đây chỉ ánh xạ chúng sang mục
// mới, nên màn mới chưa biết gì về menu vẫn có chỗ: nhóm cũ → mục theo MENU_OF_GROUP, đường cài đặt → Cài đặt.
import type { Grant } from "../api";
import { allowedScreens, type Screen } from "./nav";

export type MenuKey =
  | "home"
  | "chat"
  | "orders"
  | "live"
  | "products"
  | "stock"
  | "customers"
  | "promo"
  | "affiliate"
  | "website"
  | "channels"
  | "cod"
  | "reports"
  | "settings";

interface MenuSpec {
  key: MenuKey;
  label: string;
}

/** Bốn khu của menu: khu đầu và khu cuối không có tiêu đề. */
const LAYOUT: readonly { title?: string; items: readonly MenuSpec[] }[] = [
  {
    items: [
      { key: "home", label: "Tổng quan" },
      { key: "chat", label: "Hộp chat" },
      { key: "orders", label: "Đơn hàng" },
      { key: "live", label: "Live" },
    ],
  },
  {
    title: "Hàng hóa",
    items: [
      { key: "products", label: "Sản phẩm" },
      { key: "stock", label: "Kho hàng" },
    ],
  },
  {
    title: "Khách và bán",
    items: [
      { key: "customers", label: "Khách hàng" },
      { key: "promo", label: "Khuyến mãi" },
      { key: "affiliate", label: "CTV" },
      { key: "website", label: "Website" },
      { key: "channels", label: "Kênh bán" },
    ],
  },
  {
    title: "Tiền và số liệu",
    items: [
      { key: "cod", label: "Tiền COD" },
      { key: "reports", label: "Báo cáo" },
    ],
  },
  { items: [{ key: "settings", label: "Cài đặt" }] },
];

const MENU_OF_GROUP: Record<Screen["group"], MenuKey> = {
  "Hộp chat": "chat",
  "Đơn hàng": "orders",
  // Mục Giao hàng đã gỡ (chủ shop 24/12): việc giao hàng làm ngay trên màn Đơn hàng.
  "Vận chuyển": "orders",
  Tiền: "cod",
  "Khách hàng": "customers",
  "Khuyến mãi": "promo",
  CTV: "affiliate",
  Website: "website",
  "Kênh bán": "channels",
  "Sản phẩm": "products",
  Kho: "stock",
  "Báo cáo": "reports",
  "Hệ thống": "settings",
  "Quản trị": "settings",
};

/** Một nhóm dòng khóa dưới một mục menu; nhóm có tiêu đề thì tiêu đề đứng trên các dòng. */
export interface LockedGroup {
  title?: string;
  items: readonly string[];
}

/**
 * Mục phụ của Nhanh chưa làm: vẫn hiện dưới mục menu, có ổ khóa, không bấm được. Đúng chữ và thứ tự của plan. Dòng nào
 * đã có màn cùng tên (cùng mục menu) thì buildMenu thay bằng màn đó ngay tại chỗ, giữ thứ tự của Nhanh.
 */
export const LOCKED: Readonly<Partial<Record<MenuKey, readonly LockedGroup[]>>> = {
  products: [
    {
      items: ["Thương hiệu", "Nhà cung cấp", "Lô sản phẩm", "Thời gian lưu kho", "Tồn kho", "In mã vạch"],
    },
  ],
  stock: [
    {
      items: [
        "Chuyển kho",
        "Phiếu nháp",
        "Hạn mức tồn kho",
        "Vị trí sản phẩm",
        "Dự báo nhập hàng",
        "Tồn tổng công ty",
        "Hàng lỗi",
        "Lịch sử sửa xóa",
        "Tồn đầu kỳ",
        "Hàng hoàn của đơn cũ",
        "Hàng giữ quá lâu",
      ],
    },
  ],
  orders: [
    {
      items: [
        "Đơn trùng",
        "Đóng gói",
        "Biên bản bàn giao",
        "Chờ gửi vận chuyển",
        "Chờ duyệt gửi",
        "Khiếu nại",
        // Đã có màn ở `npm run dev:gia` (plan thanh-toan-truc-tuyen.md, việc 4); trang thật còn khóa tới khi nối API.
        ...(import.meta.env.MODE === "gia" ? [] : ["Xác nhận thanh toán"]),
      ],
    },
  ],
  promo: [
    {
      items: ["Chiết khấu", "Bảng giá", "Đổi điểm", "Quà tặng", "Hoa hồng bán hàng"],
    },
  ],
  customers: [
    {
      items: ["Thẻ khách hàng", "Nhóm khách hàng", "Hình thức chăm sóc", "Góp ý từ website"],
    },
  ],
  cod: [{ items: ["Đối soát", "Lệch đối soát", "Chưa chuyển tiền", "Tiền phải hoàn khách"] }],
  channels: [
    {
      title: "Cửa hàng",
      // Thứ tự của Nhanh (docs/plan/kenh-ban.md, việc A1). "Tìm hóa đơn", "Bán lẻ", "Trả hàng" đã có màn (screens/quay).
      // Hóa đơn điện tử đã có màn ở `npm run dev:gia` (plan hoa-don-dien-tu.md); trang thật còn khóa tới khi nối API.
      items: [
        "Tìm hóa đơn",
        "Hóa đơn nháp",
        "Bán lẻ",
        "Bán sỉ",
        ...(import.meta.env.MODE === "gia" ? [] : ["Hóa đơn điện tử"]),
        "Trả hàng",
        "Nợ quà tặng",
      ],
    },
    { title: "Sàn TMĐT", items: ["Shopee", "Tiktok", "Lazada", "Tiki", "Facebook Shop"] },
  ],
};

/** Trang tổng hợp mọi cài đặt. */
export const SETTINGS_PATH = "/cai-dat";
/** Màn Tổng quan. */
export const OVERVIEW_PATH = "/bao-cao/tong-quan";
/** Màn Lên đơn: không có trên menu, thành nút cố định ở thanh trên. */
export const NEW_ORDER_PATH = "/don/moi";

/** Đường của một màn cài đặt (kể cả chính trang tổng hợp). */
export function isSettingsPath(path: string): boolean {
  return path === SETTINGS_PATH || path.startsWith("/settings/") || path.startsWith("/cai-dat/");
}

/** Mục menu chứa màn này; null khi màn không có chỗ trên menu (Lên đơn). */
export function menuItemFor(s: Screen): MenuKey | null {
  if (s.path === NEW_ORDER_PATH) return null;
  if (s.path === OVERVIEW_PATH) return "home";
  if (isSettingsPath(s.path)) return "settings";
  if (s.path === "/live" || s.path.startsWith("/live/")) return "live";
  return MENU_OF_GROUP[s.group];
}

export interface MenuItem {
  key: MenuKey;
  label: string;
  /** Nơi bấm vào mục đến: màn con đầu tiên, riêng Cài đặt là trang tổng hợp. null: mục chỉ có dòng khóa, bấm để mở. */
  path: string | null;
  /** Màn con được thấy (không kể màn ẩn), theo thứ tự đã xếp của danh sách màn. */
  children: Screen[];
  /** Các nhóm dòng hiện sau màn con: dòng khóa (chữ), xen màn con cùng tên đã mở (Screen). */
  locked: readonly MenuGroup[];
}

/** Một nhóm dòng dưới mục menu: chữ là dòng khóa, Screen là màn con đứng đúng chỗ của dòng cùng tên. */
export interface MenuGroup {
  title?: string;
  items: readonly (string | Screen)[];
}

/**
 * Nhóm dòng của một mục theo người xem: dòng khóa trùng tên một màn được thấy thì thành màn đó. Nhóm đã có màn mà
 * người xem không thấy màn nào thì ẩn cả nhóm (thiếu quyền thì ẩn hẳn, không để lại ổ khóa).
 */
function groupsFor(groups: readonly LockedGroup[], mine: readonly Screen[], all: readonly Screen[]): MenuGroup[] {
  return groups.flatMap((g) => {
    const has = (list: readonly Screen[]) => g.items.some((t) => list.some((s) => s.label === t));
    if (has(all) && !has(mine)) return [];
    return [{ ...g, items: g.items.map((t) => mine.find((s) => s.label === t) ?? t) }];
  });
}

export interface MenuSection {
  title?: string;
  items: MenuItem[];
}

/** Mục có màn thật, thiếu quyền xem thì ẩn cả mục dù còn dòng khóa. */
const NEEDS_CHILD: readonly MenuKey[] = ["orders", "promo", "customers", "affiliate"];

/**
 * Menu theo quyền: khu và mục không còn màn nào được thấy thì bỏ. Mục có dòng khóa mà không có màn con vẫn hiện (không
 * có gì để lộ); riêng Đơn hàng, Khuyến mãi, Khách hàng và CTV cần ít nhất một màn con được thấy.
 */
export function buildMenu(screens: readonly Screen[], grants: readonly Grant[], owner?: boolean): MenuSection[] {
  const visible = allowedScreens(screens, grants).filter((s) => s.hidden !== true);
  const byKey = new Map<MenuKey, Screen[]>();
  for (const s of visible) {
    const key = menuItemFor(s);
    if (key === null) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  const sections: MenuSection[] = [];
  for (const sec of LAYOUT) {
    const items: MenuItem[] = [];
    for (const spec of sec.items) {
      const children = byKey.get(spec.key) ?? [];
      const first = children[0];
      const all = screens.filter((s) => s.hidden !== true && menuItemFor(s) === spec.key);
      const locked = groupsFor(LOCKED[spec.key] ?? [], children, all);
      // Tổng quan luôn hiện như Nhanh; thiếu quyền thì bấm vào thấy NoAccess.
      const overview = spec.key === "home" && screens.some((s) => s.path === OVERVIEW_PATH);
      // Mục toàn dòng khóa chỉ để chủ shop thấy việc còn lại; chưa biết ai là chủ (owner undefined) thì vẫn hiện.
      const bare = owner === false || locked.length === 0 || NEEDS_CHILD.includes(spec.key);
      if (first === undefined && !overview && bare) continue;
      items.push({
        key: spec.key,
        label: spec.label,
        path: spec.key === "settings" ? SETTINGS_PATH : (first?.path ?? (overview ? OVERVIEW_PATH : null)),
        children,
        locked,
      });
    }
    if (items.length > 0) sections.push({ ...(sec.title === undefined ? {} : { title: sec.title }), items });
  }
  return sections;
}

/** Trang mở đầu: Tổng quan nếu được thấy, không thì màn đầu tiên của menu; không có gì thì undefined. */
export function homePath(screens: readonly Screen[], grants: readonly Grant[]): string | undefined {
  const items = buildMenu(screens, grants).flatMap((s) => s.items);
  const home = items.find((i) => i.key === "home");
  // Mục Tổng quan hiện cả khi thiếu quyền; chỉ là trang mở đầu khi được xem.
  if (home !== undefined && home.children.length > 0) return home.path ?? undefined;
  const first =
    items.find((i) => i.key !== "settings" && i.children.length > 0) ?? items.find((i) => i.children.length > 0);
  return first?.children.find((c) => !c.path.includes(":"))?.path;
}
