// Vỏ app của giao diện mới (Task 716; bố cục C "Bàn làm việc", màu Navy vàng chủ shop chốt 18/12): máy tính có thanh
// biểu tượng trái navy chuyển màu (ô logo, số đếm vàng) và thanh trên (tìm nhanh, trạng thái đồng bộ); điện thoại có
// thanh trên và thanh menu dưới. Nội dung (`children`) chiếm phần còn lại: máy tính cuộn trong khung nội dung (khung danh
// sách – chi tiết dùng h-full), điện thoại cuộn cả trang. Danh sách menu do app truyền vào (menu thật theo quyền ở
// src/app/nav.ts khi chuyển ở bước 4).
import type { ReactNode } from "react";
import { Search, type LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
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
  children: ReactNode;
}

/** "99+" cho số đếm quá dài trong ô vàng nhỏ. */
function shortCount(n: number): string {
  return n > 99 ? "99+" : formatCount(n);
}

function initials(name: string): string {
  const w = name.trim().split(/\s+/u);
  return ((w.at(-2)?.[0] ?? "") + (w.at(-1)?.[0] ?? "")).toUpperCase();
}

function Rail({ nav, active, user }: Pick<AppShellProps, "nav" | "active" | "user">) {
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
                      <a
                        href={it.href}
                        aria-label={it.count ? `${it.label} (${formatCount(it.count)})` : it.label}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "relative grid size-10 place-items-center rounded-md transition-colors",
                          on
                            ? "bg-sidebar-accent text-sidebar-primary"
                            : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <Icon className="size-4.5" />
                        {it.count !== undefined && it.count > 0 && (
                          <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-sidebar-primary px-1 font-mono text-2xs font-semibold text-sidebar-primary-foreground tabular-nums">
                            {shortCount(it.count)}
                          </span>
                        )}
                      </a>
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
            <Avatar className="mt-auto size-8 shrink-0" tabIndex={0} aria-label={`${user.name} · ${user.role}`}>
              <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-accent-foreground">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent side="right">
            {user.name} · {user.role}
          </TooltipContent>
        </Tooltip>
      </aside>
    </TooltipProvider>
  );
}

function TopBar({ status }: { status?: ReactNode }) {
  return (
    <header className="z-20 hidden h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-6 backdrop-blur md:flex">
      <button
        type="button"
        className="flex h-ctl w-full max-w-md min-w-0 items-center gap-2 rounded-md border bg-background px-3 text-sm text-muted-foreground"
      >
        <Search className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Tìm đơn, khách, sản phẩm, SĐT…</span>
        <Kbd>⌘K</Kbd>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{status}</div>
    </header>
  );
}

function PhoneTop({ title }: { title: string }) {
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b bg-sidebar bg-linear-to-b/srgb from-rail-from to-rail-to px-3 text-sidebar-accent-foreground md:hidden">
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
        E
      </span>
      <h1 className="min-w-0 flex-1 truncate font-semibold">{title}</h1>
      <Button variant="ghost" size="icon" aria-label="Tìm" className="text-sidebar-accent-foreground">
        <Search />
      </Button>
    </header>
  );
}

function PhoneNav({ items, active }: { items: readonly NavItem[]; active: string }) {
  return (
    <nav
      aria-label="Menu dưới"
      className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-5 border-t bg-background md:hidden"
    >
      {items.map((it) => {
        const on = it.key === active;
        const Icon = it.icon;
        return (
          <a
            key={it.key}
            href={it.href}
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
          </a>
        );
      })}
    </nav>
  );
}

export function AppShell({ nav, phoneNav, active, title, user, status, children }: AppShellProps) {
  return (
    <div className="flex min-h-svh md:h-svh md:overflow-hidden">
      <Rail nav={nav} active={active} user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar status={status} />
        <PhoneTop title={title} />
        <main className="min-h-0 min-w-0 flex-1 pb-16 md:overflow-y-auto md:pb-0">{children}</main>
      </div>
      <PhoneNav items={phoneNav} active={active} />
    </div>
  );
}
