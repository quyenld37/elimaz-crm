// Vỏ của app: menu trái (Sidebar của shadcn, thu nhỏ được), điện thoại có thanh dưới bốn mục và "Thêm" mở menu đầy đủ.
// Mục và màn con theo quyền (src/app/menu.ts); màn con hiện dưới mục đang mở.
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Link, useLocation } from "react-router";
import { ChevronDown, ChevronsUpDown, Lock, LogOut, Menu, PanelLeft, UserRound } from "lucide-react";
import type { Grant } from "../api";
import { buildMenu, isSettingsPath, menuItemFor, type MenuGroup, type MenuItem, type MenuKey } from "../app/menu";
import { currentScreen, isCurrent, type Screen } from "../app/nav";
import { ACCOUNT_PATH } from "../app/session";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TEXT_LATER } from "../shared/khung";
import { subscribeMedia } from "../shared/media";
import { cn } from "cn";
import { MENU_ICON } from "./icons";
import { NavCountSink } from "./NavCount";
import { useSystemAttention } from "./useSystemAttention";

export interface LayoutProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
  /** getMe.isOwner; chưa biết thì để trống. */
  owner?: boolean | undefined;
  /** Email người đang đăng nhập; rỗng khi chưa tải xong /api/v1/me. */
  email: string;
  /** Tên người đang đăng nhập; chưa biết thì hiện email. */
  name?: string;
  /** Nhóm quyền của người đó; rỗng khi chưa xếp nhóm. */
  role?: string;
  /** Đăng nhập bằng mật khẩu: tên người dùng mở menu Sửa thông tin, Đăng xuất. */
  onSignOut?: () => void;
  /** Chưa đọc được quyền: menu vẽ đang tải, không vẽ như không có quyền. */
  loading?: boolean;
  /** Băng báo (Banner) đặt trên đầu nội dung. */
  banner: ReactNode;
  children: ReactNode;
}

interface Count {
  n: number;
  late: number;
}
type Counts = Record<string, Count>;
const NO_COUNT: Count = { n: 0, late: 0 };

/** Nhận số của một màn con (NavCount báo lên) và ghi vào bảng số của vỏ. */
function CountSlot({ screen, setCounts }: { screen: Screen; setCounts: Dispatch<SetStateAction<Counts>> }) {
  const { path } = screen;
  const sink = useCallback(
    (n: number, late: number) => {
      setCounts((prev) => (prev[path]?.n === n && prev[path].late === late ? prev : { ...prev, [path]: { n, late } }));
    },
    [path, setCounts],
  );
  return <NavCountSink value={sink}>{screen.badge}</NavCountSink>;
}

function CountChip({ c, className }: { c: Count; className?: string }) {
  if (c.n <= 0) return null;
  return (
    <Badge
      className={cn("h-5 min-w-5 rounded-full px-1.5 font-semibold tabular-nums", className)}
      variant={c.late > 0 ? "destructive" : "secondary"}
    >
      {c.n > 99 ? "99+" : c.n}
      <span className="sr-only">{c.late > 0 ? ` việc, ${String(c.late)} cần xử lý` : " việc"}</span>
    </Badge>
  );
}

const initials = (name: string) =>
  name
    .split(/[\s@]+/u)
    .filter((w) => w !== "")
    .slice(-2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

/** Bốn mục hay dùng ở thanh dưới điện thoại; mục thứ năm là "Thêm". */
const TABS: readonly { key: MenuKey; label: string }[] = [
  { key: "home", label: "Tổng quan" },
  { key: "orders", label: "Đơn" },
  { key: "chat", label: "Chat" },
  { key: "products", label: "Sản phẩm" },
];

const TABLET = "(width < 1200px)";
const onTablet = subscribeMedia(TABLET);
const isTablet = () => typeof window.matchMedia === "function" && window.matchMedia(TABLET).matches;

/** Máy tính bảng vào Hộp chat thì menu trái tự thu gọn, nhường chỗ cho khung chat; mở ra lại được, rời màn thì như cũ. */
function useMenuOpen(pathname: string) {
  const tight = useSyncExternalStore(onTablet, isTablet, () => false) && /^\/inbox(\/|$)/u.test(pathname);
  const [open, setOpen] = useState(true);
  const [tightOpen, setTightOpen] = useState(false);
  if (!tight && tightOpen) setTightOpen(false);
  return tight ? { open: tightOpen, onOpenChange: setTightOpen } : { open, onOpenChange: setOpen };
}

export function Layout(props: LayoutProps) {
  const { screens, grants, owner, email, name = "", role = "", onSignOut, loading = false, banner, children } = props;
  const { pathname } = useLocation();
  const menu = useMenuOpen(pathname);
  const [counts, setCounts] = useState<Counts>({});
  const sections = useMemo(() => buildMenu(screens, grants, owner), [screens, grants, owner]);
  const attention = useSystemAttention(grants);
  const items = sections.flatMap((s) => s.items);
  const menuScreens = items.flatMap((i) => i.children);
  const cur = currentScreen(screens, pathname);
  const curKey = cur === undefined ? null : menuItemFor(cur);

  const isActive = (item: MenuItem) =>
    curKey === item.key ||
    item.children.some((c) => isCurrent(c, pathname, menuScreens)) ||
    (item.key === "settings" && isSettingsPath(pathname));
  const countOf = (item: MenuItem): Count => {
    const own = item.children.reduce(
      (t, c) => ({ n: t.n + (counts[c.path]?.n ?? 0), late: t.late + (counts[c.path]?.late ?? 0) }),
      NO_COUNT,
    );
    // Cài đặt cộng số hệ thống cần xem (việc nền hỏng, tiến trình ngừng).
    return item.key === "settings" ? { n: own.n + attention.total, late: own.late + attention.total } : own;
  };

  return (
    <TooltipProvider>
      <SidebarProvider {...menu}>
        <Sidebar collapsible="icon">
          <Brand />
          <SidebarContent role="navigation" aria-label="Menu">
            {loading && (
              <div role="status" aria-label="Đang tải menu" className="flex flex-col gap-2 p-3">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <Skeleton key={n} className="h-8 rounded-md" />
                ))}
              </div>
            )}
            {(loading ? [] : sections).map((sec, i) => (
              <SidebarGroup key={sec.title ?? String(i)} className="py-1">
                {sec.title !== undefined && <SidebarGroupLabel>{sec.title}</SidebarGroupLabel>}
                <SidebarGroupContent>
                  <SidebarMenu className="gap-0.5">
                    {sec.items.map((item) => (
                      <MainItem
                        key={item.key}
                        item={item}
                        active={isActive(item)}
                        count={countOf(item)}
                        counts={counts}
                        isOpen={(c) => isCurrent(c, pathname, menuScreens)}
                      />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
            {items.some((i) => i.locked.length > 0) && (
              <p className="flex items-center gap-1.5 px-4 py-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                <Lock aria-hidden className="size-3.5 shrink-0" /> {TEXT_LATER}
              </p>
            )}
          </SidebarContent>
          <User email={email} displayName={name} role={role} onSignOut={onSignOut} />
        </Sidebar>
        <SidebarInset className="min-w-0 bg-page pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
          {banner}
          {children}
        </SidebarInset>
        <PhoneTabs
          tabs={TABS.flatMap((t) => {
            const item = items.find((i) => i.key === t.key);
            return item === undefined || item.path === null
              ? []
              : [{ item, to: item.path, label: t.label, active: isActive(item), count: countOf(item) }];
          })}
        />
      </SidebarProvider>
      <Toaster
        theme="light"
        position="top-center"
        closeButton
        toastOptions={{
          closeButtonAriaLabel: "Đóng thông báo",
          classNames: {
            toast: "cn-toast pointer-events-auto pr-11! shadow-lg!",
            title: "font-semibold!",
            description: "text-foreground-mid!",
            success: "border-st-green-line! bg-st-green-bg! text-st-green-fg!",
            error: "border-st-red-line! bg-st-red-bg! text-st-red-fg!",
            warning: "border-st-amber-line! bg-st-amber-bg! text-st-amber-fg!",
            info: "border-st-sky-line! bg-st-sky-bg! text-st-sky-fg!",
            closeButton:
              "top-2.5! right-2.5! left-auto! size-7! transform-none! rounded-md! border-0! bg-transparent! text-foreground-mid! hover:bg-foreground/10! [&>svg]:size-4",
          },
        }}
      />
      {items.flatMap((i) => i.children.map((c) => <CountSlot key={c.path} screen={c} setCounts={setCounts} />))}
    </TooltipProvider>
  );
}

function Brand() {
  const { toggleSidebar, isMobile } = useSidebar();
  return (
    <SidebarHeader className="flex-row items-center px-3 py-4 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:px-2">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-logo text-sm font-bold text-logo-foreground">
        M
      </span>
      <span className="font-bold tracking-tight group-data-[collapsible=icon]:hidden">ELIMAZ</span>
      {!isMobile && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto text-muted-foreground group-data-[collapsible=icon]:mx-auto"
          aria-label="Thu gọn, mở rộng menu"
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </Button>
      )}
    </SidebarHeader>
  );
}

function MainItem({
  item,
  active,
  count,
  counts,
  isOpen,
}: {
  item: MenuItem;
  active: boolean;
  count: Count;
  counts: Counts;
  isOpen: (s: Screen) => boolean;
}) {
  const { setOpenMobile, state, isMobile } = useSidebar();
  const Icon = MENU_ICON[item.key];
  const close = () => {
    setOpenMobile(false);
  };
  // Mục chỉ có dòng khóa (chưa có màn nào): bấm để mở, đóng danh sách khóa, không đi đâu.
  const [open, setOpen] = useState(false);
  const sub = item.key !== "settings" && (item.children.length > 1 || item.locked.length > 0);
  // Mục đang mở: bấm lại thì thu gọn danh sách con, bấm nữa thì mở ra; rời mục thì lần sau vào lại mở như thường.
  const [folded, setFolded] = useState(false);
  if (!active && folded) setFolded(false);
  const expanded = sub && (item.path === null ? open : active && !folded);
  // Menu thu nhỏ còn biểu tượng thì không thấy danh sách con: bấm vẫn là đi tới màn.
  const foldable = sub && active && (isMobile || state === "expanded");
  const body = (
    <>
      <Icon />
      <span className="flex-1">{item.label}</span>
      <CountChip c={count} className="group-data-[collapsible=icon]:hidden" />
    </>
  );
  const box = "h-9 gap-2.5 px-2.5 font-medium data-active:font-semibold";
  const row = (c: Screen) => (
    <SidebarMenuSubItem key={c.path}>
      <SidebarMenuSubButton asChild isActive={isOpen(c)} className="h-auto min-h-8 py-1 data-active:font-medium">
        <Link to={c.path} onClick={close} aria-current={isOpen(c) ? "page" : undefined}>
          <span className="flex-1">{c.label}</span>
          <CountChip c={counts[c.path] ?? NO_COUNT} />
        </Link>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
  return (
    <SidebarMenuItem>
      {item.path === null ? (
        <SidebarMenuButton
          tooltip={item.label}
          className={box}
          aria-expanded={open}
          onClick={() => {
            setOpen((v) => !v);
          }}
        >
          {body}
          <ChevronDown
            aria-hidden
            className={cn("text-muted-foreground group-data-[collapsible=icon]:hidden", open && "rotate-180")}
          />
        </SidebarMenuButton>
      ) : (
        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className={box}>
          <Link
            to={item.path}
            onClick={(e) => {
              if (!foldable) {
                close();
                return;
              }
              // Ctrl, Cmd, Shift + bấm: để trình duyệt mở tab mới.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              setFolded((v) => !v);
            }}
            aria-current={active && !expanded ? "page" : undefined}
            aria-expanded={foldable ? expanded : undefined}
          >
            {body}
            {foldable && <ChevronDown aria-hidden className={cn("text-muted-foreground", expanded && "rotate-180")} />}
          </Link>
        </SidebarMenuButton>
      )}
      {expanded && (
        <SidebarMenuSub className="my-1">
          {item.children.filter((c) => !item.locked.some((g) => g.items.includes(c))).map(row)}
          {item.locked.map((g, i) => (
            <LockedRows key={g.title ?? String(i)} group={g} row={row} />
          ))}
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  );
}

/** Dòng khóa dưới một mục menu: chữ mờ, ổ khóa, không bấm được. Dòng đã có màn thì vẽ như màn con (row). */
function LockedRows({ group, row }: { group: MenuGroup; row: (c: Screen) => ReactNode }) {
  return (
    <>
      {group.title !== undefined && (
        <li className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group.title}</li>
      )}
      {group.items.map((t) =>
        typeof t !== "string" ? (
          row(t)
        ) : (
          <SidebarMenuSubItem key={t}>
            <span
              aria-disabled="true"
              className="flex min-h-8 items-center gap-2 px-2 py-1 text-sm text-muted-foreground/70"
            >
              <span className="flex-1">{t}</span>
              <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
            </span>
          </SidebarMenuSubItem>
        ),
      )}
    </>
  );
}

function User({
  email,
  displayName,
  role,
  onSignOut,
}: {
  email: string;
  displayName: string;
  role: string;
  onSignOut: (() => void) | undefined;
}) {
  const { setOpenMobile } = useSidebar();
  const name = displayName || email || (onSignOut === undefined ? "" : "Tài khoản");
  const under = role || (name === email ? "" : email);
  if (name === "") return null;
  const who = (
    <>
      <Avatar className="size-8">
        <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-strong">
          {initials(name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
        <div className="truncate text-sm font-semibold">{name}</div>
        {under !== "" && <div className="truncate text-xs text-muted-foreground">{under}</div>}
      </div>
    </>
  );
  const box = "flex min-w-0 items-center gap-2.5";
  return (
    <SidebarFooter className="border-t p-3 group-data-[collapsible=icon]:p-2">
      {onSignOut === undefined ? (
        <div className={box}>{who}</div>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              aria-label={`Tài khoản ${name}`}
              className={cn(box, "h-auto w-full justify-start p-1 text-left font-normal")}
            >
              {who}
              <ChevronsUpDown aria-hidden className="text-muted-foreground group-data-[collapsible=icon]:hidden" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuItem asChild className="max-md:min-h-11">
              <Link
                to={ACCOUNT_PATH}
                onClick={() => {
                  setOpenMobile(false);
                }}
              >
                <UserRound /> Sửa thông tin tài khoản
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem className="max-md:min-h-11" onSelect={onSignOut}>
              <LogOut /> Đăng xuất
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SidebarFooter>
  );
}

function PhoneTabs({
  tabs,
}: {
  tabs: readonly { item: MenuItem; to: string; label: string; active: boolean; count: Count }[];
}) {
  const { setOpenMobile } = useSidebar();
  const box = "relative h-14 flex-1 flex-col gap-1 rounded-none px-0 text-xs font-medium text-muted-foreground";
  return (
    <nav
      aria-label="Mục chính"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {tabs.map(({ item, to, label, active, count }) => {
        const Icon = MENU_ICON[item.key];
        return (
          <Button key={item.key} asChild variant="ghost" className={cn(box, active && "text-primary-strong")}>
            <Link to={to} aria-current={active ? "page" : undefined}>
              <Icon className="size-5" />
              {label}
              <CountChip c={count} className="absolute top-1 left-1/2 ml-1.5 h-4 min-w-4 px-1" />
            </Link>
          </Button>
        );
      })}
      <Button
        variant="ghost"
        className={box}
        onClick={() => {
          setOpenMobile(true);
        }}
      >
        <Menu className="size-5" />
        Thêm
      </Button>
    </nav>
  );
}
