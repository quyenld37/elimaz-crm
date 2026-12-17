// Khung điều hướng K1 (Task 577; mockup docs/mockups/ux-2911/man-chinh.html, HV7–HV11): từ 1000 px có cột menu trái 240 px
// gồm 12 mục có biểu tượng và số việc, mục có màn con mở xuống khi bấm (chỉ mục đang đứng mở sẵn).
// ux-0312 (apps/crm/DESIGN.md, chủ shop duyệt 03/12): thanh trên không lặp tiêu đề trang và không còn nút "Lên đơn" (nút
// này chỉ ở màn Đơn hàng); laptop: đường dẫn (của PageHeader, không có thì "nhóm / màn"), ô tìm ⌘K, tài khoản; điện
// thoại: ☰, "‹ mục cha" khi màn có đường dẫn, tìm. Menu trượt từ trái, và thanh 4 mục hay dùng dưới đáy (Tổng quan,
// Chat, Đơn, Giao) cùng "Thêm" mở menu đầy đủ.
// Menu = Sidebar của shadcn/ui (Task 704, chủ shop chọn 17/12): từ 768px là cột trái; dưới 768px là tấm trượt (Sheet)
// mở bằng ☰. Menu mở: phần nội dung bị inert, Escape hay bấm nền mờ thì đóng và trả focus về ☰; bấm một mục thì đi và đóng.
import { cn } from "../ui/cn";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Link, useLocation } from "react-router";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import type { Grant } from "../api";
import { buildMenu, isSettingsPath, menuItemFor, SETTINGS_PATH, type MenuItem, type MenuKey } from "../app/menu";
import { currentScreen, isCurrent, type Screen } from "../app/nav";
import { Avatar, OfflineBanner, ShadButton } from "../ui";
import { ChevronRightIcon, MenuIcon } from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { Icon } from "./icons";
import { NavCountChip, NavCountSink } from "./NavCount";
import { SearchPalette } from "./SearchPalette";
import { SettingsToc } from "./SettingsHub";
import { useAccount } from "./useAccount";
import { useSystemAttention } from "./useSystemAttention";

// Biến CSS bề rộng cột menu của Sidebar shadcn, truyền qua style của SidebarProvider.
declare module "react" {
  interface CSSProperties {
    "--sidebar-width"?: string;
  }
}

export interface LayoutProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
  /** Email người đang đăng nhập; rỗng khi chưa tải xong /api/v1/me. */
  email: string;
  /** Mã người đang đăng nhập (để tìm tên và vai trò ở góc tài khoản); chưa biết thì chỉ hiện email. */
  userId?: string;
  /** Băng báo (Banner) đặt trên đầu nội dung. */
  banner: ReactNode;
  children: ReactNode;
}

type Counts = Record<string, { n: number; late: number }>;

/** Nhận số của một mục con (NavCount báo lên) và ghi vào bảng số của khung; không đổi thì giữ bảng cũ. */
function CountSlot({
  path,
  setCounts,
  children,
}: {
  path: string;
  setCounts: Dispatch<SetStateAction<Counts>>;
  children: ReactNode;
}) {
  const sink = useCallback(
    (n: number, late: number) => {
      setCounts((prev) => {
        const old = prev[path];
        return old?.n === n && old.late === late ? prev : { ...prev, [path]: { n, late } };
      });
    },
    [path, setCounts],
  );
  return <NavCountSink value={sink}>{children}</NavCountSink>;
}
// Mục menu theo mockup ux-1212 kiểu 1: viên bo góc cao 40 (44 trên điện thoại), chữ display 14; đang chọn nền trắng, chữ
// chàm đậm, đậm vừa. SidebarMenuButton gốc: cao 32, chữ 14 font thân, đang chọn nền accent.
const NAV_BTN =
  "h-auto min-h-10 gap-2.5 rounded-r px-3 font-display text-sm text-ink hover:bg-surface-strong data-[active=true]:bg-paper data-[active=true]:font-semibold data-[active=true]:text-primary-deep max-md:min-h-11";
const NAV_SUB =
  "h-auto min-h-9 rounded-r px-3 text-small text-ink hover:bg-surface-strong data-[active=true]:bg-paper data-[active=true]:font-semibold data-[active=true]:text-primary-deep";

/** Bốn mục hay dùng ở thanh dưới điện thoại (HV11), theo thứ tự. */
const TABS = ["home", "chat", "orders", "delivery"] as const;
const TAB_LABEL: Partial<Record<MenuKey, string>> = {
  home: "Tổng quan",
  chat: "Chat",
  orders: "Đơn",
  delivery: "Giao",
};

export function Layout(props: LayoutProps) {
  // Cột menu 240px như mockup; menu trượt điện thoại 300px.
  return (
    <SidebarProvider style={{ "--sidebar-width": "240px" }}>
      <Shell {...props} />
    </SidebarProvider>
  );
}

function Shell({ screens, grants, email, userId, banner, children }: LayoutProps) {
  const { pathname } = useLocation();
  const { openMobile: open, setOpenMobile: setOpen } = useSidebar();
  const [searching, setSearching] = useState(false);
  const [manual, setManual] = useState<Record<string, boolean>>({});
  const [counts, setCounts] = useState<Counts>({});
  const menuBtn = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const sections = useMemo(() => buildMenu(screens, grants), [screens, grants]);
  const items = sections.flatMap((s) => s.items);
  const menuScreens = items.flatMap((i) => i.children);
  const cur = currentScreen(screens, pathname);
  const curKey = cur === undefined ? null : menuItemFor(cur);
  // Đường dẫn mặc định của thanh trên (laptop) khi màn không khai đường dẫn ở PageHeader: "nhóm / màn".
  const curItem = items.find((i) => i.key === curKey);
  const trail =
    pathname === SETTINGS_PATH
      ? ["Cài đặt", "Tất cả cài đặt"]
      : curKey === "settings" && cur !== undefined
        ? ["Cài đặt", cur.label]
        : [curItem?.label, cur?.label].filter(
            (x, i, a): x is string => x !== undefined && x !== "" && a.indexOf(x) === i,
          );
  const account = useAccount(grants, userId);
  const attention = useSystemAttention(grants);
  const who = account?.name ?? email;
  const initial = who.charAt(0).toUpperCase();
  const settingsItems = items.find((i) => i.key === "settings")?.children ?? [];

  // Đóng menu trượt khi bấm một mục; Sheet (Radix) tự trả focus về ☰ khi đóng bằng Esc hay nền mờ.
  const leaving = useRef(false);
  const close = () => {
    leaving.current = true;
    setOpen(false);
  };

  const total = (item: MenuItem) => {
    let n = 0;
    let late = 0;
    for (const c of item.children) {
      n += counts[c.path]?.n ?? 0;
      late += counts[c.path]?.late ?? 0;
    }
    // H3: mục Cài đặt cộng số hệ thống cần xem (việc nền hỏng, tiến trình ngừng), màu đỏ.
    if (item.key === "settings") {
      n += attention.total;
      late += attention.total;
    }
    return { n, late };
  };

  // Menu trượt vừa mở: con trỏ bàn phím vào mục đầu của menu (Sheet tự giữ con trỏ trong menu, Esc đóng, trả về ☰).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      // Đóng bằng Esc hay nền mờ: trả con trỏ về ☰ (Safari không đặt con trỏ vào nút khi bấm, nên Radix không biết chỗ
      // cũ). Đóng vì bấm một mục để đi trang khác thì thôi.
      if (wasOpen.current && !leaving.current) window.setTimeout(() => menuBtn.current?.focus(), 0);
      wasOpen.current = false;
      leaving.current = false;
      return;
    }
    wasOpen.current = true;
    const id = window.setTimeout(() => {
      const nav = navRef.current;
      (nav?.querySelector<HTMLElement>("a, button") ?? nav)?.focus();
    }, 0);
    return () => {
      window.clearTimeout(id);
    };
  }, [open]);

  // HV9: ⌘K / Ctrl K mở ô tìm ở mọi màn.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const isActive = (item: MenuItem) =>
    item.children.some((c) => isCurrent(c, pathname, menuScreens)) ||
    curKey === item.key ||
    (item.key === "settings" && isSettingsPath(pathname));

  const frame = curKey === "settings" && pathname !== SETTINGS_PATH && settingsItems.length > 0;
  const tabs = TABS.flatMap((k) => items.filter((i) => i.key === k));

  const menu = (
    <nav aria-label="Menu chính" ref={navRef} tabIndex={-1} className="outline-none">
      {sections.map((sec, si) => (
        <SidebarGroup
          className="nav-g py-1"
          role="group"
          aria-label={sec.title ?? (si === 0 ? "Hằng ngày" : "Cài đặt")}
          key={sec.title ?? String(si)}
        >
          {sec.title !== undefined && (
            <SidebarGroupLabel aria-hidden="true" className="text-xs font-semibold text-label">
              {sec.title}
            </SidebarGroupLabel>
          )}
          <SidebarMenu>
            {sec.items.map((item) => {
              const active = isActive(item);
              const sum = total(item);
              const sub = item.children.length > 1 && item.key !== "settings";
              const expanded = manual[item.key] ?? active;
              const icon = <Icon name={item.key} />;
              const chip = <NavCountChip n={sum.n} late={sum.late} />;
              const hidden =
                item.key !== "settings" && !sub
                  ? item.children.map((c) => (
                      <CountSlot key={c.path} path={c.path} setCounts={setCounts}>
                        <span hidden>{c.badge}</span>
                      </CountSlot>
                    ))
                  : null;
              if (!sub)
                return (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton asChild isActive={active} className={NAV_BTN}>
                      <Link className="nav-a" to={item.path} aria-current={active ? "page" : undefined} onClick={close}>
                        {icon}
                        <span className="grow truncate">{item.label}</span>
                        {chip}
                      </Link>
                    </SidebarMenuButton>
                    {hidden}
                  </SidebarMenuItem>
                );
              return (
                <Collapsible
                  key={item.key}
                  asChild
                  open={expanded}
                  onOpenChange={(v) => {
                    setManual((m) => ({ ...m, [item.key]: v }));
                  }}
                >
                  <SidebarMenuItem className="group/collapsible">
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton
                        className={cn(NAV_BTN, "nav-a")}
                        data-active={active ? "true" : undefined}
                        aria-controls={`nav-sub-${item.key}`}
                      >
                        {icon}
                        <span className="grow truncate">{item.label}</span>
                        {chip}
                        <ChevronRightIcon
                          className="chev ml-auto size-4 text-label transition-transform group-data-[state=open]/collapsible:rotate-90"
                          aria-hidden="true"
                        />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent id={`nav-sub-${item.key}`} className="nav-sub">
                      <SidebarMenuSub className="mr-0 border-l-0 pr-0">
                        {item.children.map((c) => (
                          <CountSlot key={c.path} path={c.path} setCounts={setCounts}>
                            <SidebarMenuSubItem>
                              <SidebarMenuSubButton
                                asChild
                                isActive={isCurrent(c, pathname, menuScreens)}
                                className={NAV_SUB}
                              >
                                <Link
                                  className="nav-s"
                                  to={c.path}
                                  aria-current={isCurrent(c, pathname, menuScreens) ? "page" : undefined}
                                  onClick={close}
                                >
                                  <span className="grow truncate">{c.label}</span>
                                  {c.badge}
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          </CountSlot>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </nav>
  );

  return (
    <div className={cn("app flex min-h-svh w-full", open && "nav-open")}>
      <Sidebar className="side border-r border-rule">
        <SidebarHeader className="brand flex-row items-baseline gap-2 px-6 pt-4 pb-2">
          <span className="wordmark">ELIMAZ</span>
          <span className="xs text-label font-semibold tracking-[0.08em]">CRM</span>
        </SidebarHeader>
        <SidebarContent>{menu}</SidebarContent>
        {email !== "" && (
          <SidebarFooter
            className="side-user mx-6 mb-2 flex-row items-center gap-2 border-t border-rule px-0 pt-4 text-small"
            title={email}
          >
            <Avatar name={who} />
            <span className="side-user-t grid min-w-0">
              <b className="ellip">{who}</b>
              <span className="small muted ellip">
                {account === null ? "" : `${account.role} · `}
                {email}
              </span>
            </span>
          </SidebarFooter>
        )}
      </Sidebar>
      {/* Không dùng SidebarInset: nó là <main>, mà thanh trên (banner) phải nằm ngoài <main>. */}
      <div className="page relative flex w-full min-w-0 flex-1 flex-col">
        <header className="top">
          <ShadButton
            variant="outline"
            size="icon"
            type="button"
            ref={menuBtn}
            className="ibtn top-menu size-tap rounded-r border-rule bg-paper"
            aria-label="Mở menu"
            aria-expanded={open}
            onClick={() => {
              setOpen(true);
            }}
          >
            <MenuIcon aria-hidden="true" className="size-5" />
          </ShadButton>
          {/* PageHeader đưa đường dẫn của màn vào đây (createPortal); không có thì hiện "nhóm / màn". */}
          <div className="top-crumb" id="top-crumb">
            {trail.length > 0 && (
              <ol className="top-trail">
                {trail.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            )}
          </div>
          <span className="wordmark xs top-wm">ELIMAZ</span>
          {/* Ô cắm của màn (Hộp chat: chip "Khách chưa trả lời", chuông âm báo); màn khác để trống. */}
          <span id="top-slot" className="top-slot" />
          <ShadButton
            variant="ghost"
            type="button"
            className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent top-search"
            aria-label="Tìm mọi thứ"
            onClick={() => {
              setSearching(true);
            }}
          >
            <Icon name="search" size={16} />
            <span className="top-search-t">Tìm đơn, khách, mã sản phẩm</span>
            <Kbd className="h-auto bg-transparent">⌘K</Kbd>
          </ShadButton>
          {email !== "" && (
            <ShadButton
              variant="outline"
              size="icon"
              type="button"
              className="ibtn top-user size-tap rounded-r border-rule bg-paper"
              aria-label={`Tài khoản ${who === email ? email : `${who} (${email})`}`}
              onClick={() => {
                setOpen(true);
              }}
            >
              {initial}
            </ShadButton>
          )}
        </header>
        <main
          className="main max-md:has-[.ui-bulk]:pb-[calc(var(--space-xl)+176px)] md:[.ui-guide-open_&]:pr-[calc(360px+var(--space-md)+var(--space-lg))]"
          inert={open}
        >
          {banner}
          <OfflineBanner />
          {frame ? (
            <div className="settings-frame">
              <SettingsToc items={settingsItems} pathname={pathname} attention={attention} />
              <div className="settings-body">{children}</div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
      {tabs.length > 0 && (
        <nav className="tabbar" aria-label="Menu nhanh" inert={open}>
          {tabs.map((i) => (
            <Link key={i.key} to={i.path} aria-current={isActive(i) ? "page" : undefined}>
              <Icon name={i.key} />
              <span>{TAB_LABEL[i.key]}</span>
            </Link>
          ))}
          <ShadButton
            variant="ghost"
            className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent"
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            <Icon name="menu" />
            <span>Thêm</span>
          </ShadButton>
        </nav>
      )}
      <SearchPalette
        open={searching}
        onClose={() => {
          setSearching(false);
        }}
        screens={menuScreens}
        allScreens={screens}
        grants={grants}
      />
    </div>
  );
}
