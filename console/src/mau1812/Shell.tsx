// Khung app của trang mẫu (Task 715): menu trái trên máy tính, thanh trên + thanh dưới trên điện thoại. Mỗi hướng một
// kiểu menu: A danh sách gọn chữ nhỏ, B danh sách thoáng nền ấm, C thanh biểu tượng tối.
import type { ReactNode } from "react";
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
  Search,
  Settings,
  Shirt,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "cn";
import type { Huong, Man } from "./data";

interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}

const NAV: NavItem[][] = [
  [
    { key: "tong", label: "Tổng quan", icon: LayoutDashboard },
    { key: "don", label: "Đơn hàng", icon: ShoppingBag, count: 37 },
    { key: "khach", label: "Khách hàng", icon: Users },
    { key: "chat", label: "Chat", icon: MessageCircle, count: 12 },
  ],
  [
    { key: "sp", label: "Sản phẩm", icon: Shirt },
    { key: "kho", label: "Kho", icon: Warehouse },
    { key: "km", label: "Khuyến mãi", icon: Percent },
    { key: "vc", label: "Vận chuyển", icon: Truck },
    { key: "yc", label: "Yêu cầu về đơn", icon: LifeBuoy, count: 3 },
  ],
  [
    { key: "ctv", label: "CTV", icon: Handshake },
    { key: "cod", label: "Đối soát COD", icon: Banknote },
    { key: "ky", label: "Kỳ chi", icon: Wallet },
    { key: "bc", label: "Báo cáo", icon: ChartColumn },
    { key: "cai", label: "Cài đặt", icon: Settings },
  ],
];

const GROUP = ["Bán hàng", "Hàng hóa", "Tiền và đối tác"];

const PHONE_NAV: NavItem[] = [
  { key: "don", label: "Đơn", icon: ShoppingBag, count: 37 },
  { key: "khach", label: "Khách", icon: Users },
  { key: "sp", label: "Sản phẩm", icon: Package },
  { key: "chat", label: "Chat", icon: MessageCircle, count: 12 },
  { key: "them", label: "Thêm", icon: Menu },
];

function SideList({ huong, active }: { huong: Huong; active: Man }) {
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-svh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex",
        huong === "a" ? "w-56" : "w-64",
      )}
    >
      <div className={cn("flex items-center gap-2 px-4", huong === "a" ? "h-12" : "h-16")}>
        <span className="grid size-7 place-items-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
          E
        </span>
        <span className="font-semibold tracking-wide text-foreground">ELIMAZ</span>
        <span className="text-xs text-muted-foreground">CRM</span>
      </div>
      <nav className={cn("flex flex-1 flex-col overflow-y-auto px-2", huong === "a" ? "gap-3 pt-1" : "gap-5 pt-2")}>
        {NAV.map((group, gi) => (
          <div key={GROUP[gi]} className="flex flex-col gap-px">
            <div
              className={cn(
                "px-2 pb-1 text-muted-foreground",
                huong === "a" ? "text-2xs font-medium tracking-wider uppercase" : "text-xs font-medium",
              )}
            >
              {GROUP[gi]}
            </div>
            {group.map((it) => {
              const on = it.key === active;
              const Icon = it.icon;
              return (
                <a
                  key={it.key}
                  href="#"
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2 transition-colors",
                    huong === "a" ? "h-8 text-small" : "h-10 text-sm",
                    on
                      ? huong === "a"
                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                        : "bg-sidebar-accent font-medium text-primary shadow-xs"
                      : "hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icon className={cn("shrink-0", huong === "a" ? "size-4" : "size-4.5", on && "text-primary")} />
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.count !== undefined && (
                    <span
                      className={cn("font-mono text-xs tabular-nums", on ? "text-primary" : "text-muted-foreground")}
                    >
                      {it.count}
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="flex items-center gap-2 border-t border-sidebar-border p-3">
        <Avatar className="size-7">
          <AvatarFallback className="text-xs">HL</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-small font-medium text-foreground">Hồ Thị Lan</div>
          <div className="truncate text-xs text-muted-foreground">CSKH · Cửa hàng Q.1</div>
        </div>
      </div>
    </aside>
  );
}

function Rail({ active }: { active: Man }) {
  return (
    <TooltipProvider>
      <aside className="sticky top-0 hidden h-svh w-14 shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar py-3 text-sidebar-foreground md:flex">
        <span className="mb-3 grid size-8 place-items-center rounded-md bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
          E
        </span>
        {NAV.flat().map((it) => {
          const on = it.key === active;
          const Icon = it.icon;
          return (
            <Tooltip key={it.key}>
              <TooltipTrigger asChild>
                <a
                  href="#"
                  aria-label={it.label}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "relative grid size-10 place-items-center rounded-md transition-colors",
                    on
                      ? "bg-sidebar-accent text-sidebar-primary"
                      : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icon className="size-4.5" />
                  {it.count !== undefined && (
                    <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-sidebar-primary px-1 font-mono text-2xs font-semibold text-sidebar-primary-foreground">
                      {it.count}
                    </span>
                  )}
                </a>
              </TooltipTrigger>
              <TooltipContent side="right">{it.label}</TooltipContent>
            </Tooltip>
          );
        })}
        <Avatar className="mt-auto size-8">
          <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-accent-foreground">HL</AvatarFallback>
        </Avatar>
      </aside>
    </TooltipProvider>
  );
}

function TopBar({ huong }: { huong: Huong }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-20 hidden items-center gap-3 border-b bg-background/95 px-6 backdrop-blur md:flex",
        huong === "a" ? "h-12" : huong === "b" ? "h-16 bg-page/95" : "h-14",
      )}
    >
      <button
        type="button"
        className={cn(
          "flex w-full max-w-md items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground",
          "h-ctl",
        )}
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Tìm đơn, khách, sản phẩm, SĐT…</span>
        <Kbd>⌘K</Kbd>
      </button>
      <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
        <span className="size-2 rounded-full bg-st-green-fg" />
        Đồng bộ lúc 14:02
      </div>
    </header>
  );
}

function PhoneTop({ title, huong }: { title: string; huong: Huong }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex items-center gap-2 border-b px-3 md:hidden",
        huong === "b" ? "h-14 bg-page" : "h-12 bg-background",
        huong === "c" && "bg-sidebar text-sidebar-accent-foreground",
      )}
    >
      <span
        className={cn(
          "grid size-7 place-items-center rounded-md text-xs font-semibold",
          huong === "c" ? "bg-sidebar-primary text-sidebar-primary-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        E
      </span>
      <span className="flex-1 truncate font-semibold">{title}</span>
      <Button variant="ghost" size="icon" aria-label="Tìm">
        <Search />
      </Button>
    </header>
  );
}

function PhoneNav({ active, huong }: { active: Man; huong: Huong }) {
  return (
    <nav
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-background md:hidden",
        huong === "b" ? "h-16" : "h-14",
      )}
    >
      {PHONE_NAV.map((it) => {
        const on = it.key === active;
        const Icon = it.icon;
        return (
          <a
            key={it.key}
            href="#"
            className={cn(
              "relative flex flex-col items-center justify-center gap-0.5 text-2xs",
              on ? "font-semibold text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="size-5" />
            {it.label}
            {it.count !== undefined && (
              <Badge className="absolute top-1.5 left-1/2 ml-1 h-4 min-w-4 px-1 text-2xs">{it.count}</Badge>
            )}
          </a>
        );
      })}
    </nav>
  );
}

export function Shell({
  huong,
  active,
  title,
  children,
}: {
  huong: Huong;
  active: Man;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-svh">
      {huong === "c" ? <Rail active={active} /> : <SideList huong={huong} active={active} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar huong={huong} />
        <PhoneTop title={title} huong={huong} />
        <main className={cn("flex-1", huong === "b" ? "pb-20 md:pb-0" : "pb-16 md:pb-0")}>{children}</main>
      </div>
      <PhoneNav active={active} huong={huong} />
    </div>
  );
}
