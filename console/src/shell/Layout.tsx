// Khung điều hướng K1 (Task 577; mockup docs/mockups/ux-2911/man-chinh.html, HV7–HV11): từ 1000 px có cột menu trái 240 px
// gồm 12 mục có biểu tượng và số việc, mục có màn con mở xuống khi bấm (chỉ mục đang đứng mở sẵn).
// ux-0312 (apps/crm/DESIGN.md, chủ shop duyệt 03/12): thanh trên không lặp tiêu đề trang và không còn nút "Lên đơn" (nút
// này chỉ ở màn Đơn hàng); laptop: đường dẫn (của PageHeader, không có thì "nhóm / màn"), ô tìm ⌘K, tài khoản; điện
// thoại: ☰, "‹ mục cha" khi màn có đường dẫn, tìm. Menu trượt từ trái, và thanh 4 mục hay dùng dưới đáy (Tổng quan,
// Chat, Đơn, Giao) cùng "Thêm" mở menu đầy đủ.
// Menu mở: phần nội dung bị inert, Escape hay bấm nền mờ thì đóng và trả focus về ☰; bấm một mục thì đi và đóng.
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
import type { Grant } from "../api";
import { buildMenu, isSettingsPath, menuItemFor, SETTINGS_PATH, type MenuItem, type MenuKey } from "../app/menu";
import { currentScreen, isCurrent, type Screen } from "../app/nav";
import { Avatar, OfflineBanner } from "../ui";
import { Icon } from "./icons";
import { NavCountChip, NavCountSink } from "./NavCount";
import { SearchPalette } from "./SearchPalette";
import { SettingsToc } from "./SettingsHub";
import { useAccount } from "./useAccount";
import { useSystemAttention } from "./useSystemAttention";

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
/** Bốn mục hay dùng ở thanh dưới điện thoại (HV11), theo thứ tự. */
const TABS = ["home", "chat", "orders", "delivery"] as const;
const TAB_LABEL: Partial<Record<MenuKey, string>> = {
  home: "Tổng quan",
  chat: "Chat",
  orders: "Đơn",
  delivery: "Giao",
};

export function Layout({ screens, grants, email, userId, banner, children }: LayoutProps) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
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

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) menuBtn.current?.focus();
  }, []);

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

  useEffect(() => {
    if (!open) return;
    const nav = navRef.current;
    (nav?.querySelector<HTMLElement>("a, button") ?? nav)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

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

  return (
    <div
      className={cn("app lg:has-[.ui-work-split.is-open]:grid-cols-[240px_minmax(0,1fr)_520px]", open && "nav-open")}
    >
      <aside className="side" id="side-nav">
        <div className="brand">
          <span className="wordmark">ELIMAZ</span>
          <span className="xs">CRM</span>
        </div>
        <nav aria-label="Menu chính" ref={navRef} tabIndex={-1}>
          {sections.map((sec, si) => (
            <div
              className="nav-g"
              role="group"
              aria-label={sec.title ?? (si === 0 ? "Hằng ngày" : "Cài đặt")}
              key={sec.title ?? String(si)}
            >
              {sec.title !== undefined && <p aria-hidden="true">{sec.title}</p>}
              {sec.items.map((item) => {
                const active = isActive(item);
                const sum = total(item);
                const sub = item.children.length > 1 && item.key !== "settings";
                const expanded = manual[item.key] ?? active;
                const icon = <Icon name={item.key} />;
                const chip = <NavCountChip n={sum.n} late={sum.late} />;
                return (
                  <div className="ni" key={item.key}>
                    {sub ? (
                      <button
                        type="button"
                        className="nav-a"
                        aria-expanded={expanded}
                        aria-controls={`nav-sub-${item.key}`}
                        data-active={active ? "true" : undefined}
                        onClick={() => {
                          setManual((m) => ({ ...m, [item.key]: !expanded }));
                        }}
                      >
                        {icon}
                        <span className="grow">{item.label}</span>
                        {chip}
                        <span className="chev" aria-hidden="true">
                          {expanded ? "▾" : "▸"}
                        </span>
                      </button>
                    ) : (
                      <Link
                        className="nav-a"
                        to={item.path}
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          close(false);
                        }}
                      >
                        {icon}
                        <span className="grow">{item.label}</span>
                        {chip}
                      </Link>
                    )}
                    {item.key !== "settings" && (
                      <div className="nav-sub" id={`nav-sub-${item.key}`} hidden={!sub || !expanded}>
                        {item.children.map((c) => (
                          <CountSlot key={c.path} path={c.path} setCounts={setCounts}>
                            {sub ? (
                              <Link
                                className="nav-s"
                                to={c.path}
                                aria-current={isCurrent(c, pathname, menuScreens) ? "page" : undefined}
                                onClick={() => {
                                  close(false);
                                }}
                              >
                                <span className="grow">{c.label}</span>
                                {c.badge}
                              </Link>
                            ) : (
                              <span hidden>{c.badge}</span>
                            )}
                          </CountSlot>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
        {email !== "" && (
          <div className="side-user" title={email}>
            <Avatar name={who} />
            <span className="side-user-t">
              <b className="ellip">{who}</b>
              <span className="small muted ellip">
                {account === null ? "" : `${account.role} · `}
                {email}
              </span>
            </span>
          </div>
        )}
      </aside>
      {open && (
        <button
          type="button"
          className="scrim"
          aria-label="Đóng menu"
          onClick={() => {
            close(true);
          }}
        />
      )}
      <div className="page">
        <header className="top">
          <button
            type="button"
            ref={menuBtn}
            className="ibtn top-menu"
            aria-label="Mở menu"
            aria-expanded={open}
            aria-controls="side-nav"
            onClick={() => {
              setOpen(true);
            }}
          >
            ☰
          </button>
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
          <button
            type="button"
            className="top-search"
            aria-label="Tìm mọi thứ"
            onClick={() => {
              setSearching(true);
            }}
          >
            <Icon name="search" size={16} />
            <span className="top-search-t">Tìm đơn, khách, mã sản phẩm</span>
            <kbd>⌘K</kbd>
          </button>
          {email !== "" && (
            <button
              type="button"
              className="ibtn top-user"
              aria-label={`Tài khoản ${who === email ? email : `${who} (${email})`}`}
              onClick={() => {
                setOpen(true);
              }}
            >
              {initial}
            </button>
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
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            <Icon name="menu" />
            <span>Thêm</span>
          </button>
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
