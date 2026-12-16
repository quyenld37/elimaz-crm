// Menu 12 mục của khung (K1, Task 577; mockup docs/mockups/ux-2911/man-chinh.html, HV7, HV8, HV10, HV13).
// Mỗi màn vẫn tự khai `group` và `path` trong route.tsx (src/app/loadScreens.ts); bảng ở đây chỉ ánh xạ chúng sang mục
// mới, nên màn mới chưa biết gì về menu vẫn có chỗ: nhóm cũ → mục theo MENU_OF_GROUP, đường cài đặt → Cài đặt.
import type { Grant } from "../api";
import { allowedScreens, type Screen } from "./nav";

export type MenuKey =
  | "home"
  | "chat"
  | "orders"
  | "delivery"
  | "live"
  | "products"
  | "stock"
  | "customers"
  | "promo"
  | "affiliate"
  | "website"
  | "cod"
  | "reports"
  | "settings";

interface MenuSpec {
  key: MenuKey;
  label: string;
}

/** Bốn khu của menu (mockup): khu đầu và khu cuối không có tiêu đề. */
const LAYOUT: readonly { title?: string; items: readonly MenuSpec[] }[] = [
  {
    items: [
      { key: "home", label: "Tổng quan" },
      { key: "chat", label: "Hộp chat" },
      { key: "orders", label: "Đơn hàng" },
      { key: "delivery", label: "Giao hàng" },
      { key: "live", label: "Live" },
    ],
  },
  {
    title: "Hàng hóa",
    items: [
      { key: "products", label: "Sản phẩm" },
      { key: "stock", label: "Kho" },
    ],
  },
  {
    title: "Khách và bán",
    items: [
      { key: "customers", label: "Khách hàng" },
      { key: "promo", label: "Khuyến mãi" },
      { key: "affiliate", label: "CTV" },
      { key: "website", label: "Website" },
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
  "Vận chuyển": "delivery",
  Tiền: "cod",
  "Khách hàng": "customers",
  "Khuyến mãi": "promo",
  CTV: "affiliate",
  Website: "website",
  "Sản phẩm": "products",
  Kho: "stock",
  "Báo cáo": "reports",
  "Hệ thống": "settings",
  "Quản trị": "settings",
};

/** Trang tổng hợp mọi cài đặt (HV8). */
export const SETTINGS_PATH = "/cai-dat";
/** Màn Tổng quan (HV13). */
export const OVERVIEW_PATH = "/bao-cao/tong-quan";
/** Màn Lên đơn: không có trên menu, thành nút cố định ở thanh trên (HV10). */
export const NEW_ORDER_PATH = "/don/moi";

/** Đường của một màn cài đặt (kể cả chính trang tổng hợp). */
export function isSettingsPath(path: string): boolean {
  return (
    path === SETTINGS_PATH ||
    path.startsWith("/settings/") ||
    path.startsWith("/cai-dat/") ||
    path === "/website/khoa-dich-vu"
  );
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
  /** Nơi bấm vào mục đến: màn con đầu tiên, riêng Cài đặt là trang tổng hợp. */
  path: string;
  /** Màn con được thấy (không kể màn ẩn), theo thứ tự đã xếp của danh sách màn. */
  children: Screen[];
}

export interface MenuSection {
  title?: string;
  items: MenuItem[];
}

/** Menu theo quyền: khu và mục không còn màn nào được thấy thì bỏ. */
export function buildMenu(screens: readonly Screen[], grants: readonly Grant[]): MenuSection[] {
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
      if (first === undefined) continue;
      items.push({
        key: spec.key,
        label: spec.label,
        path: spec.key === "settings" ? SETTINGS_PATH : first.path,
        children,
      });
    }
    if (items.length > 0) sections.push({ ...(sec.title === undefined ? {} : { title: sec.title }), items });
  }
  return sections;
}

/** Trang mở đầu (HV13): Tổng quan nếu được thấy, không thì màn đầu tiên của menu; không có gì thì undefined. */
export function homePath(screens: readonly Screen[], grants: readonly Grant[]): string | undefined {
  const items = buildMenu(screens, grants).flatMap((s) => s.items);
  const home = items.find((i) => i.key === "home");
  if (home !== undefined) return home.path;
  const first = items.find((i) => i.key !== "settings") ?? items[0];
  return first?.children.find((c) => !c.path.includes(":"))?.path;
}
