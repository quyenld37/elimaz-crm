// Biểu tượng của mục menu (lucide).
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
  Store,
  Users,
  Video,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import type { MenuKey } from "../app/menu";

export const MENU_ICON: Readonly<Record<MenuKey, LucideIcon>> = {
  home: LayoutDashboard,
  chat: MessageCircle,
  orders: ShoppingBag,
  live: Video,
  products: Shirt,
  stock: Warehouse,
  customers: Users,
  promo: Percent,
  affiliate: Handshake,
  website: Globe,
  channels: Store,
  cod: Banknote,
  reports: ChartColumn,
  settings: Settings,
};
