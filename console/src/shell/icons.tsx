// Biểu tượng của menu (mockup ux-2911: nét 1.7, 20 px): bộ icon lucide của shadcn/ui. Chỉ trang trí: tên mục đã có chữ.
import {
  BanknoteIcon,
  ChartColumnIcon,
  GlobeIcon,
  HouseIcon,
  MenuIcon,
  MessageSquareIcon,
  PackageIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ShirtIcon,
  ShoppingBagIcon,
  TagIcon,
  TruckIcon,
  UserIcon,
  UsersIcon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Banknote,
  ChartColumn,
  Globe,
  Handshake,
  LayoutDashboard,
  MessageCircle,
  Percent,
  Settings,
  Shirt,
  ShoppingBag,
  Truck,
  Users,
  Video,
  Warehouse,
} from "lucide-react";
import type { MenuKey } from "../app/menu";

/** Biểu tượng mục menu của vỏ mới (thanh trái, thanh dưới điện thoại), theo màn mẫu bước 1 (Task 715, 719). */
export const MENU_ICON: Readonly<Record<MenuKey, LucideIcon>> = {
  home: LayoutDashboard,
  chat: MessageCircle,
  orders: ShoppingBag,
  delivery: Truck,
  live: Video,
  products: Shirt,
  stock: Warehouse,
  customers: Users,
  promo: Percent,
  affiliate: Handshake,
  website: Globe,
  cod: Banknote,
  reports: ChartColumn,
  settings: Settings,
};

const ICONS: Record<MenuKey | "menu" | "search" | "plus", LucideIcon> = {
  home: HouseIcon,
  chat: MessageSquareIcon,
  orders: ShoppingBagIcon,
  delivery: TruckIcon,
  live: VideoIcon,
  products: ShirtIcon,
  stock: PackageIcon,
  customers: UserIcon,
  promo: TagIcon,
  affiliate: UsersIcon,
  website: GlobeIcon,
  cod: BanknoteIcon,
  reports: ChartColumnIcon,
  settings: SettingsIcon,
  menu: MenuIcon,
  search: SearchIcon,
  plus: PlusIcon,
};

export function Icon({ name, size = 20 }: { name: MenuKey | "menu" | "search" | "plus"; size?: number }) {
  const Svg = ICONS[name];
  return <Svg className="nav-ic" size={size} strokeWidth={1.7} aria-hidden="true" focusable="false" />;
}
