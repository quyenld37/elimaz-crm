// Trang khung dùng chung (Task 716): khung-1812.html?man=manh|don|kho|form|lendon|tong&tt=…; man=form, don thêm hop
// (lô 2, xem FormsDemo, OrdersDemo); man=don thêm ct, luu, quyen, mo
// (xem OrdersDemo). Vỏ app thật của giao diện mới bọc mọi màn; menu là menu giả đủ 14 mục.
import {
  Banknote,
  ChartColumn,
  Handshake,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  MessageCircle,
  Package,
  Percent,
  Settings,
  Shirt,
  ShoppingBag,
  SquarePen,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { AppShell, type NavItem } from "../shared/khung";
import { DonMau } from "./DonMau";
import { FormsDemo } from "./FormsDemo";
import { KhoDemo } from "./KhoDemo";
import { LenDon } from "./LenDon";
import { OrdersDemo } from "./OrdersDemo";
import { Pieces } from "./Pieces";
import { TongQuan } from "./TongQuan";

const link = (man: string) => `?man=${man}`;

const NAV: NavItem[][] = [
  [
    { key: "tong", label: "Tổng quan", icon: LayoutDashboard, href: link("tong") },
    { key: "don", label: "Đơn hàng", icon: ShoppingBag, href: link("don"), count: 37 },
    { key: "lendon", label: "Lên đơn", icon: SquarePen, href: link("lendon") },
    { key: "khach", label: "Khách hàng", icon: Users, href: "#" },
    { key: "chat", label: "Chat", icon: MessageCircle, href: "#", count: 1284 },
  ],
  [
    { key: "form", label: "Sản phẩm", icon: Shirt, href: link("form") },
    { key: "kho", label: "Kho", icon: Warehouse, href: link("kho") },
    { key: "km", label: "Khuyến mãi", icon: Percent, href: "#" },
    { key: "vc", label: "Vận chuyển", icon: Truck, href: "#" },
    { key: "yc", label: "Yêu cầu về đơn", icon: LifeBuoy, href: "#", count: 3 },
  ],
  [
    { key: "ctv", label: "CTV", icon: Handshake, href: "#" },
    { key: "cod", label: "Đối soát COD", icon: Banknote, href: "#" },
    { key: "ky", label: "Kỳ chi", icon: Wallet, href: "#" },
    { key: "bc", label: "Báo cáo", icon: ChartColumn, href: "#" },
    { key: "manh", label: "Cài đặt", icon: Settings, href: link("manh") },
  ],
];

const PHONE_NAV: NavItem[] = [
  { key: "don", label: "Đơn", icon: ShoppingBag, href: link("don"), count: 37 },
  { key: "lendon", label: "Lên đơn", icon: SquarePen, href: link("lendon") },
  { key: "tong", label: "Tổng quan", icon: LayoutDashboard, href: link("tong") },
  { key: "sp", label: "Sản phẩm", icon: Package, href: "#" },
  { key: "manh", label: "Thêm", icon: Menu, href: link("manh") },
];

const TITLE: Record<string, string> = {
  form: "Sản phẩm",
  kho: "Kho",
  don: "Đơn hàng",
  don719: "Đơn hàng",
  lendon: "Lên đơn",
  tong: "Tổng quan",
  manh: "Mảnh nhỏ",
};

export function KhungApp() {
  const [q] = useSearchParams();
  const man = q.get("man") ?? "don";
  const tt = q.get("tt") ?? "thuong";
  return (
    <AppShell
      nav={NAV}
      phoneNav={PHONE_NAV}
      active={man === "don719" ? "don" : man}
      title={TITLE[man] ?? "ELIMAZ"}
      user={{ name: "Hồ Thị Lan", role: "CSKH · Cửa hàng Q.1" }}
      status={
        <>
          <span className="size-2 rounded-full bg-st-green-fg" />
          Đồng bộ lúc 14:02
        </>
      }
    >
      {man === "manh" && <Pieces />}
      {man === "kho" && <KhoDemo />}
      {man === "form" && <FormsDemo tt={tt} hop={q.get("hop")} />}
      {man === "lendon" && <LenDon tt={tt} />}
      {man === "tong" && <TongQuan tt={tt} />}
      {man === "don719" && (
        <DonMau
          nhom={q.get("nhom")}
          tt={tt}
          chon={q.get("chon") === "1"}
          loc={q.get("loc") === "1"}
          ct={q.get("ct")}
          luu={q.get("luu")}
          quyen={q.get("quyen")}
        />
      )}
      {man === "don" && (
        <OrdersDemo
          tt={tt}
          du={q.get("du")}
          ct={q.get("ct")}
          luu={q.get("luu")}
          quyen={q.get("quyen")}
          hop={q.get("hop")}
        />
      )}
    </AppShell>
  );
}
