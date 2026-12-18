// Vỏ app của giao diện mới (Task 716; bố cục C "Bàn làm việc", màu Navy vàng chủ shop chốt 18/12): máy tính có thanh
// biểu tượng trái navy chuyển màu (ô logo, số đếm vàng) và thanh trên (tìm nhanh, trạng thái đồng bộ); điện thoại có
// thanh trên và thanh menu dưới. Nội dung (`children`) chiếm phần còn lại: máy tính cuộn trong khung nội dung (khung danh
// sách – chi tiết dùng h-full), điện thoại cuộn cả trang. Danh sách menu do app truyền vào (menu thật theo quyền:
// src/shell/Layout.tsx). Task 719 (chủ shop chốt 19/12): vỏ của app thật; mục có từ hai màn con có hàng tab con dưới
// thanh trên; điện thoại có "Thêm" mở menu đầy đủ.
import { useState, type ReactNode } from "react";
import { Menu, Search, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "cn";
import { formatCount } from "./format";

export interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** Số việc chờ (ô vàng); 0 hoặc không có thì không hiện. */
  count?: number;
  /** Trong số đó có việc quá hạn: ô đỏ. */
  late?: boolean;
}

export interface AppShellProps {
  /** Nhóm menu trái (máy tính), cách nhau một vạch. */
  nav: readonly (readonly NavItem[])[];
  /** Tối đa 5 mục của thanh menu dưới trên điện thoại. */
  phoneNav: readonly NavItem[];
  active: string;
  /** Tên màn, hiện ở thanh trên điện thoại. */
  title: string;
  user: { name: string; role: string };
  /** Góc phải thanh trên (trạng thái đồng bộ, thông báo). */
  status?: ReactNode;
  /** Màn con của mục đang đứng (từ hai màn): hàng tab con dưới thanh trên. */
  subNav?: readonly NavItem[];
  /** Màn con đang đứng (key của subNav). */
  subActive?: string;
  /** Mở ô tìm nhanh (nút tìm, ⌘K do app bắt). */
  onSearch?: () => void;
  /** Băng báo (mất kết nối, API tạm ngừng) đặt trên đầu nội dung. */
  banner?: ReactNode;
  /** Nội dung tấm "Thêm" (menu đầy đủ) của điện thoại; không có thì thanh dưới chỉ có phoneNav. */
  phoneMenu?: (close: () => void) => ReactNode;
  children: ReactNode;
}

/** "99+" cho số đếm quá dài trong ô vàng nhỏ. */
function shortCount(n: number): string {
  return n > 99 ? "99+" : formatCount(n);
}

/** Tên mục cho trình đọc màn hình: kèm số việc chờ, có quá hạn thì nói ra (chữ "99+" chỉ là hình). */
function railLabel(it: NavItem): string {
  if (it.count === undefined || it.count <= 0) return it.label;
  return `${it.label} (${formatCount(it.count)} việc${it.late === true ? ", có việc quá hạn" : ""})`;
}

function initials(name: string): string {
  const w = name.trim().split(/\s+/u);
  return ((w.at(-2)?.[0] ?? "") + (w.at(-1)?.[0] ?? "")).toUpperCase();
}

function Rail({ nav, active, user }: Pick<AppShellProps, "nav" | "active" | "user">) {
  const who = user.role === "" ? user.name : `${user.name} · ${user.role}`;
  return (
    <TooltipProvider>
      <aside className="hidden h-svh w-14 shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar bg-linear-to-b/srgb from-rail-from to-rail-to py-3 text-sidebar-foreground md:flex">
        <span className="mb-3 grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
          E
        </span>
        <nav aria-label="Menu" className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
          {nav.map((group, gi) => (
            <div key={gi} className="flex flex-col gap-1">
              {group.map((it) => {
                const on = it.key === active;
                const Icon = it.icon;
                return (
                  <Tooltip key={it.key}>
                    <TooltipTrigger asChild>
                      <Link
                        to={it.href}
                        aria-label={railLabel(it)}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "relative grid size-10 place-items-center rounded-md transition-colors",
                          on
                            ? "bg-sidebar-accent text-sidebar-primary"
                            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <Icon className="size-4.5" />
                        {it.count !== undefined && it.count > 0 && (
                          <span
                            className={cn(
                              "absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 font-mono text-2xs font-semibold tabular-nums",
                              it.late === true
                                ? "bg-destructive text-primary-foreground"
                                : "bg-sidebar-primary text-sidebar-primary-foreground",
                            )}
                          >
                            {shortCount(it.count)}
                          </span>
                        )}
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent side="right">{it.label}</TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </nav>
        <Tooltip>
          <TooltipTrigger asChild>
            <Avatar className="mt-auto size-8 shrink-0" tabIndex={0} aria-label={who}>
              <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-accent-foreground">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent side="right">{who}</TooltipContent>
        </Tooltip>
      </aside>
    </TooltipProvider>
  );
}

function TopBar({ status, onSearch }: { status?: ReactNode; onSearch?: () => void }) {
  return (
    <header className="z-20 hidden h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-6 backdrop-blur md:flex">
      <button
        type="button"
        aria-label="Tìm mọi thứ"
        onClick={onSearch}
        className="flex h-ctl w-full max-w-md min-w-0 items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground"
      >
        <Search className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Tìm đơn, khách, sản phẩm, SĐT…</span>
        <Kbd>⌘K</Kbd>
      </button>
      {/* Ô cắm của màn (Hộp chat: "Khách chưa trả lời", chuông âm báo) dựng vào #top-slot bằng portal. */}
      <div id="top-slot" className="ml-auto flex min-w-0 items-center gap-2" />
      <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{status}</div>
    </header>
  );
}

/** Hàng tab con: các màn con của mục đang đứng (chủ shop 19/12). Tab là link: đổi màn, không đổi nội dung tại chỗ. */
function SubNav({ items, active }: { items: readonly NavItem[]; active: string | undefined }) {
  return (
    <div data-shell="subnav" className="shrink-0 overflow-x-auto border-b bg-background px-3 md:px-6">
      <Tabs value={active ?? ""} activationMode="manual">
        <TabsList variant="line" aria-label="Màn con" className="h-10">
          {items.map((it) => (
            <TabsTrigger key={it.key} value={it.key} asChild className="flex-none px-2.5">
              <Link to={it.href} aria-current={it.key === active ? "page" : undefined}>
                {it.label}
                {it.count !== undefined && it.count > 0 && (
                  <span
                    className={cn(
                      "font-mono text-xs tabular-nums",
                      it.late === true ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {formatCount(it.count)}
                  </span>
                )}
              </Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}

function PhoneTop({ title, onSearch }: { title: string; onSearch?: () => void }) {
  return (
    <header
      data-shell="phone-top"
      className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b bg-sidebar bg-linear-to-b/srgb from-rail-from to-rail-to px-3 text-sidebar-accent-foreground md:hidden"
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
        E
      </span>
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-sidebar-accent-foreground">{title}</h1>
      {/* Ô cắm của màn trên điện thoại (Hộp chat: chip "Chưa trả lời", chuông), như #top-slot của máy tính. */}
      <div id="top-slot-phone" className="flex min-w-0 shrink items-center gap-1" />
      <Button
        variant="ghost"
        size="icon"
        aria-label="Tìm"
        className="text-sidebar-accent-foreground"
        onClick={onSearch}
      >
        <Search />
      </Button>
    </header>
  );
}

function PhoneNav({
  items,
  active,
  menu,
}: {
  items: readonly NavItem[];
  active: string;
  menu?: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <nav
      aria-label="Menu dưới"
      data-shell="phone-nav"
      className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t bg-background md:hidden"
    >
      {items.map((it) => {
        const on = it.key === active;
        const Icon = it.icon;
        return (
          <Link
            key={it.key}
            to={it.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "relative flex min-w-0 flex-col items-center justify-center gap-0.5 text-2xs",
              on ? "font-semibold text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="size-5" />
            <span className="max-w-full truncate px-1">{it.label}</span>
            {it.count !== undefined && it.count > 0 && (
              <Badge className="absolute top-1.5 left-1/2 ml-1 h-4 min-w-4 px-1 text-2xs">{shortCount(it.count)}</Badge>
            )}
          </Link>
        );
      })}
      {menu !== undefined && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger className="flex min-w-0 flex-col items-center justify-center gap-0.5 text-2xs text-muted-foreground">
            <Menu className="size-5" />
            <span className="max-w-full truncate px-1">Thêm</span>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Menu</SheetTitle>
            </SheetHeader>
            {menu(close)}
          </SheetContent>
        </Sheet>
      )}
    </nav>
  );
}

export function AppShell(p: AppShellProps) {
  const { nav, phoneNav, active, title, user, status, subNav = [], children } = p;
  return (
    // Nền, cỡ chữ đặt ở gốc vỏ (không dựa vào body): CSS cũ styles.css còn đặt body 14px nền trắng cho màn cũ.
    <div className="flex min-h-svh bg-page text-base leading-normal text-foreground md:h-svh md:overflow-hidden">
      <Rail nav={nav} active={active} user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar status={status} onSearch={p.onSearch} />
        <PhoneTop title={title} onSearch={p.onSearch} />
        {subNav.length > 1 && <SubNav items={subNav} active={p.subActive} />}
        {/* data-shell: chỗ bám cho màn cần chiếm trọn màn hình (Hộp chat đang mở hội thoại trên điện thoại). */}
        <main data-shell="main" className="flex min-h-0 min-w-0 flex-1 flex-col pb-16 md:overflow-y-auto md:pb-0">
          {p.banner}
          <div className="min-h-0 min-w-0 flex-1">{children}</div>
        </main>
      </div>
      <PhoneNav items={phoneNav} active={active} menu={p.phoneMenu} />
    </div>
  );
}
