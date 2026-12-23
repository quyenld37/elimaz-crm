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
  Truck,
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
