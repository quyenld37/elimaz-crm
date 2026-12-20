// Vỏ app của giao diện mới (Task 716; bố cục C "Bàn làm việc", màu Navy vàng chủ shop chốt 18/12): máy tính có thanh
// biểu tượng trái navy chuyển màu (ô logo, số đếm vàng) và thanh trên (tìm nhanh, trạng thái đồng bộ); điện thoại có
// thanh trên và thanh menu dưới. Nội dung (`children`) chiếm phần còn lại: máy tính cuộn trong khung nội dung (khung danh
// sách – chi tiết dùng h-full), điện thoại cuộn cả trang. Danh sách menu do app truyền vào (menu thật theo quyền:
// src/shell/Layout.tsx). Task 719 (chủ shop chốt 19/12): vỏ của app thật; thanh trái là Sidebar của shadcn, mặc định thu
// gọn, nút ở thanh trên mở rộng; màn con nằm trong menu (không hàng tab con); điện thoại có "Thêm" mở menu đầy đủ.
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Menu, PanelLeft, Search, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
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
  /** Màn con (từ hai màn): hiện trong menu trái, mỗi màn một trang. */
  children?: readonly NavItem[];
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
  /** Màn con đang đứng (key trong `children` của mục đang đứng). */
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

/** Ô số việc chờ: vàng, quá hạn đỏ. Thu gọn: nằm bên phải biểu tượng (không đè); mở rộng: cuối dòng. */
function CountChip({ it }: { it: NavItem }) {
  if (it.count === undefined || it.count <= 0) return null;
  return (
    <span
      data-slot="count"
      className={cn(
        "absolute top-1/2 right-2 grid h-4 min-w-4 -translate-y-1/2 place-items-center rounded-full px-1 font-mono text-2xs font-semibold tabular-nums",
        "group-data-[collapsible=icon]:top-0 group-data-[collapsible=icon]:right-auto group-data-[collapsible=icon]:left-7.5 group-data-[collapsible=icon]:translate-y-0",
        it.late === true
          ? "bg-destructive text-primary-foreground"
          : "bg-sidebar-primary text-sidebar-primary-foreground",
      )}
    >
      {shortCount(it.count)}
    </span>
  );
}

// Nút của một mục: mở rộng cao 32px như menu của shadcn (đủ chỗ cho mọi mục ở màn 768px cao); thu gọn thì ô 40px giữa
// thanh, chữ ẩn; mục đang đứng chữ vàng.
const ITEM =
  "relative text-sidebar-foreground data-active:bg-sidebar-accent data-active:text-sidebar-primary group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:overflow-visible [&_svg]:size-4.5";

/** Màn con trong menu (chủ shop 19/12, thay hàng tab con): mở rộng thì xếp dưới mục, thu gọn thì bấm biểu tượng mở
 *  danh sách bên phải. */
function NavEntry({ it, on, subActive }: { it: NavItem; on: boolean; subActive: string | undefined }) {
  const { state } = useSidebar();
  const Icon = it.icon;
  const subs = it.children ?? [];
  const inner = (
    <>
      <Icon aria-hidden="true" />
      <CountChip it={it} />
      <span data-cat-chu="" className="truncate pr-6 group-data-[collapsible=icon]:hidden">
        {it.label}
      </span>
    </>
  );
  if (subs.length < 2) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={on} tooltip={it.label} className={ITEM}>
          <Link to={it.href} aria-label={railLabel(it)} aria-current={on ? "page" : undefined}>
            {inner}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }
  const subLink = (c: NavItem) => (
    <Link to={c.href} aria-current={c.key === subActive ? "page" : undefined}>
      <span data-cat-chu="" title={c.label} className="truncate">
        {c.label}
      </span>
      {c.count !== undefined && c.count > 0 && (
        <span
          className={cn(
            "ml-auto font-mono text-xs tabular-nums",
            c.late === true ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {formatCount(c.count)}
        </span>
      )}
    </Link>
  );
  if (state === "collapsed") {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              isActive={on}
              aria-label={railLabel(it)}
              aria-current={on ? "page" : undefined}
              className={ITEM}
            >
              {inner}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={20} className="min-w-52">
            <DropdownMenuLabel>{it.label}</DropdownMenuLabel>
            {subs.map((c) => (
              <DropdownMenuItem key={c.key} asChild className={cn(c.key === subActive && "font-semibold text-primary")}>
                {subLink(c)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }
  return (
    <Collapsible asChild defaultOpen={on}>
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={on} className={ITEM}>
          <Link to={it.href} aria-label={railLabel(it)} aria-current={on ? "page" : undefined}>
            {inner}
          </Link>
        </SidebarMenuButton>
        <CollapsibleTrigger asChild>
          <SidebarMenuAction
            aria-label={`Màn con của ${it.label}`}
            className="data-[state=open]:[&>svg]:rotate-90 [&>svg]:transition-transform"
          >
            <ChevronRight />
          </SidebarMenuAction>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {subs.map((c) => (
              <SidebarMenuSubItem key={c.key}>
                <SidebarMenuSubButton
                  asChild
                  isActive={c.key === subActive}
                  className="data-active:text-sidebar-primary"
                >
                  {subLink(c)}
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function Rail({ nav, active, user, subActive }: Pick<AppShellProps, "nav" | "active" | "user" | "subActive">) {
  const who = user.role === "" ? user.name : `${user.name} · ${user.role}`;
  return (
    <Sidebar
      collapsible="icon"
      className="border-sidebar-border print:hidden *:data-[slot=sidebar-inner]:bg-linear-to-b/srgb *:data-[slot=sidebar-inner]:from-rail-from *:data-[slot=sidebar-inner]:to-rail-to"
    >
      <SidebarHeader className="flex-row items-center gap-2 px-4 pt-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
          E
        </span>
        <span className="font-semibold text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden">
          ELIMAZ
        </span>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Menu">
          {nav.map((group, gi) => (
            <SidebarGroup key={gi}>
              <SidebarMenu>
                {group.map((it) => (
                  <NavEntry key={it.key} it={it} on={it.key === active} subActive={subActive} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
      <SidebarFooter className="flex-row items-center gap-2 px-4 pb-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Avatar className="size-8 shrink-0" tabIndex={0} aria-label={who}>
              <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-accent-foreground">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent side="right">{who}</TooltipContent>
        </Tooltip>
        {/* Tên dài xuống dòng, không cắt (máy dò vỡ 19/12). */}
        <span className="min-w-0 text-sm leading-tight break-words text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden">
          {user.name}
        </span>
      </SidebarFooter>
    </Sidebar>
  );
}

/** Nút thu gọn / mở rộng thanh trái (chủ shop 19/12: mặc định thu gọn). ⌘B cũng bật tắt (shadcn Sidebar). */
function RailToggle() {
  const { state, toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={state === "collapsed" ? "Mở rộng menu" : "Thu gọn menu"}
      aria-expanded={state === "expanded"}
      onClick={toggleSidebar}
    >
      <PanelLeft />
    </Button>
  );
}

function TopBar({ status, onSearch }: { status?: ReactNode; onSearch?: () => void }) {
  return (
    <header className="z-20 hidden h-14 print:hidden shrink-0 items-center gap-3 border-b bg-background/95 pr-6 pl-3 backdrop-blur md:flex">
      <RailToggle />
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
      <div id="top-slot" className="ml-auto flex shrink-0 items-center gap-2" />
      <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{status}</div>
    </header>
  );
}

function PhoneTop({ title, onSearch }: { title: string; onSearch?: () => void }) {
  return (
    <header
      data-shell="phone-top"
      className="sticky top-0 z-30 flex h-12 items-center print:hidden gap-2 border-b bg-sidebar bg-linear-to-b/srgb from-rail-from to-rail-to px-3 text-sidebar-accent-foreground md:hidden"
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
      className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t bg-background md:hidden print:hidden"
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

/** Gắn data-ban-phim lên <html> khi phím di chuyển focus được bấm, gỡ khi bấm chuột hoặc chạm (theme.css: vòng focus
 *  của tab chỉ hiện khi dùng bàn phím). */
function useKeyboardMark() {
  useEffect(() => {
    const root = document.documentElement;
    const keys = new Set(["Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
    const onKey = (e: KeyboardEvent) => {
      if (keys.has(e.key)) root.setAttribute("data-ban-phim", "");
    };
    const onPointer = () => {
      root.removeAttribute("data-ban-phim");
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
      root.removeAttribute("data-ban-phim");
    };
  }, []);
}

export function AppShell(p: AppShellProps) {
  const { nav, phoneNav, active, title, user, status, children } = p;
  useKeyboardMark();
  return (
    // Thanh trái mặc định thu gọn (chủ shop 19/12); thu gọn rộng 4.5rem để ô số nằm cạnh biểu tượng.
    <TooltipProvider>
      <SidebarProvider
        defaultOpen={false}
        className="bg-page text-base leading-normal text-foreground md:h-svh md:overflow-hidden *:data-[slot=sidebar]:[--sidebar-width-icon:4.5rem]"
      >
        <Rail nav={nav} active={active} user={user} subActive={p.subActive} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar status={status} onSearch={p.onSearch} />
          <PhoneTop title={title} onSearch={p.onSearch} />
          {/* data-shell: chỗ bám cho màn cần chiếm trọn màn hình (Hộp chat đang mở hội thoại trên điện thoại). */}
          <main data-shell="main" className="flex min-h-0 min-w-0 flex-1 flex-col pb-16 md:overflow-y-auto md:pb-0">
            {p.banner}
            <div className="min-h-0 min-w-0 flex-1">{children}</div>
          </main>
        </div>
        <PhoneNav items={phoneNav} active={active} menu={p.phoneMenu} />
      </SidebarProvider>
    </TooltipProvider>
  );
}
