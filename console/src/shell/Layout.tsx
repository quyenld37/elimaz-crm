// Vỏ của app (Task 719, chủ shop chốt 19/12: vỏ và theme mới cho cả app từ bước 4 của
// docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md): AppShell của khung (thanh biểu tượng navy trái, thanh trên có ô tìm ⌘K,
// điện thoại có thanh dưới và "Thêm" mở menu đầy đủ). Menu theo quyền như trước (src/app/menu.ts: 14 mục, màn con của
// mỗi mục); mục có từ hai màn con thì màn con nằm trong menu trái (chủ shop 19/12, bỏ hàng tab con).
// Số việc chờ: màn khai `badge: <NavCount … />` trong route.tsx; vỏ vẽ ẩn các badge đó để nhận số (NavCountSink) rồi
// cộng lên mục cha. Màn nào cũng chiếm trọn vùng nội dung (Task 719b: bộ cũ, lề `.main` và mục lục Cài đặt cũ đã bỏ).
import { useCallback, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Link, useLocation } from "react-router";
import type { Grant } from "../api";
import { buildMenu, isSettingsPath, menuItemFor, SETTINGS_PATH, type MenuItem, type MenuKey } from "../app/menu";
import { currentScreen, isCurrent, type Screen } from "../app/nav";
import { AppShell, type NavItem } from "../shared/khung";
import { cn } from "cn";
import { MENU_ICON } from "./icons";
import { NavCountSink } from "./NavCount";
import { SearchPalette } from "./SearchPalette";
import { SettingsToc } from "./SettingsToc";
import { useAccount } from "./useAccount";
import { useSystemAttention } from "./useSystemAttention";

export interface LayoutProps {
  screens: readonly Screen[];
  grants: readonly Grant[];
  /** Email người đang đăng nhập; rỗng khi chưa tải xong /api/v1/me. */
  email: string;
  /** Mã người đang đăng nhập (để tìm tên và vai trò); chưa biết thì chỉ hiện email. */
  userId?: string;
  /** Băng báo (Banner) đặt trên đầu nội dung. */
  banner: ReactNode;
  children: ReactNode;
}

type Counts = Record<string, { n: number; late: number }>;

/** Nhận số của một màn con (NavCount báo lên) và ghi vào bảng số của vỏ; không đổi thì giữ bảng cũ. */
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

/** Bốn mục hay dùng ở thanh dưới điện thoại, theo thứ tự; mục thứ năm là "Thêm". */
const TABS: readonly MenuKey[] = ["home", "chat", "orders", "delivery"];
const TAB_LABEL: Partial<Record<MenuKey, string>> = {
  home: "Tổng quan",
  chat: "Chat",
  orders: "Đơn",
  delivery: "Giao",
};

export function Layout({ screens, grants, email, userId, banner, children }: LayoutProps) {
  const { pathname } = useLocation();
  const [searching, setSearching] = useState(false);
  const [counts, setCounts] = useState<Counts>({});
  const sections = useMemo(() => buildMenu(screens, grants), [screens, grants]);
  const items = sections.flatMap((s) => s.items);
  const menuScreens = items.flatMap((i) => i.children);
  const cur = currentScreen(screens, pathname);
  const curKey = cur === undefined ? null : menuItemFor(cur);
  const account = useAccount(grants, userId);
  const attention = useSystemAttention(grants);

  const total = (item: MenuItem) => {
    let n = 0;
    let late = 0;
    for (const c of item.children) {
      n += counts[c.path]?.n ?? 0;
      late += counts[c.path]?.late ?? 0;
    }
    // Mục Cài đặt cộng số hệ thống cần xem (việc nền hỏng, tiến trình ngừng), màu đỏ.
    if (item.key === "settings") {
      n += attention.total;
      late += attention.total;
    }
    return { n, late };
  };
  const isActive = (item: MenuItem) =>
    item.children.some((c) => isCurrent(c, pathname, menuScreens)) ||
    curKey === item.key ||
    (item.key === "settings" && isSettingsPath(pathname));
  const navItem = (item: MenuItem, label = item.label): NavItem => {
    const sum = total(item);
    // Màn con lên menu trái (chủ shop 19/12, thay hàng tab con); Cài đặt có trang mục lục riêng nên không có.
    const kids =
      item.key === "settings" || item.children.length < 2
        ? undefined
        : item.children.map((c) => ({
            key: c.path,
            label: c.label,
            icon: MENU_ICON[item.key],
            href: c.path,
            count: counts[c.path]?.n ?? 0,
            late: (counts[c.path]?.late ?? 0) > 0,
          }));
    return {
      key: item.key,
      label,
      icon: MENU_ICON[item.key],
      href: item.path,
      count: sum.n,
      late: sum.late > 0,
      ...(kids === undefined ? {} : { children: kids }),
    };
  };

  // ⌘K / Ctrl K mở ô tìm ở mọi màn.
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

  const activeItem = items.find(isActive);
  // Màn cài đặt (trừ trang Tất cả cài đặt) có mục lục cài đặt bọc quanh (Task 726).
  const settingsItems =
    activeItem?.key === "settings" && pathname !== SETTINGS_PATH
      ? activeItem.children.filter((c) => !c.path.includes(":"))
      : null;
  const subActive = activeItem?.children.find((c) => isCurrent(c, pathname, menuScreens))?.path;
  // Điện thoại: thanh trên ghi tên mục (chủ shop 19/12, như mẫu "Đơn hàng"); tên màn con ở đầu trang.
  const title = pathname === SETTINGS_PATH ? "Cài đặt" : (activeItem?.label ?? cur?.label ?? "ELIMAZ");

  // Badge của mọi màn con vẽ ẩn để nhận số (cả khi mục đó không đang mở).
  const countSinks = items.flatMap((item) =>
    item.children.map((c) => (
      <CountSlot key={c.path} path={c.path} setCounts={setCounts}>
        <span hidden>{c.badge}</span>
      </CountSlot>
    )),
  );

  const phoneMenu = (close: () => void) => (
    <nav aria-label="Menu chính" className="flex flex-col gap-4 px-4 pb-6">
      {sections.map((sec, si) => (
        <div key={sec.title ?? String(si)} className="flex flex-col gap-1">
          {sec.title !== undefined && <p className="text-xs font-semibold text-muted-foreground">{sec.title}</p>}
          {sec.items.map((item) => (
            <div key={item.key} className="flex flex-col">
              <Link
                to={item.path}
                onClick={close}
                aria-current={isActive(item) ? "page" : undefined}
                className={cn(
                  "rounded-md px-2 py-2 text-sm font-medium",
                  isActive(item) && "bg-primary-soft text-primary",
                )}
              >
                {item.label}
              </Link>
              {item.key !== "settings" &&
                item.children.length > 1 &&
                item.children.map((c) => (
                  <Link
                    key={c.path}
                    to={c.path}
                    onClick={close}
                    aria-current={isCurrent(c, pathname, menuScreens) ? "page" : undefined}
                    className="rounded-md py-1.5 pr-2 pl-5 text-sm text-muted-foreground aria-[current=page]:text-primary"
                  >
                    {c.label}
                  </Link>
                ))}
            </div>
          ))}
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <AppShell
        nav={sections.map((s) => s.items.map((i) => navItem(i)))}
        phoneNav={TABS.flatMap((k) => items.filter((i) => i.key === k)).map((i) => navItem(i, TAB_LABEL[i.key]))}
        active={activeItem?.key ?? ""}
        title={title}
        user={account === null ? { name: email, role: "" } : { name: account.name, role: `${account.role} · ${email}` }}
        {...(subActive === undefined ? {} : { subActive })}
        onSearch={() => {
          setSearching(true);
        }}
        banner={banner}
        phoneMenu={phoneMenu}
      >
        {settingsItems === null ? (
          children
        ) : (
          <div className="flex min-h-full min-w-0 flex-col lg:flex-row">
            <SettingsToc items={settingsItems} pathname={pathname} attention={attention} />
            <div className="min-w-0 flex-1">{children}</div>
          </div>
        )}
      </AppShell>
      <div hidden>{countSinks}</div>
      <SearchPalette
        open={searching}
        onClose={() => {
          setSearching(false);
        }}
        screens={menuScreens}
        allScreens={screens}
        grants={grants}
      />
    </>
  );
}
