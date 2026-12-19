// Ô tìm mọi thứ (HV9, ⌘K / Ctrl K): gõ mã đơn, 4 số cuối SĐT, tên khách, mã mẫu rồi chọn dòng để nhảy thẳng tới; gõ tên
// màn để đi tới màn. Chỉ tìm loại mà người dùng có quyền xem màn (API vẫn kiểm quyền thật). Lỗi tải hiện riêng, không vẽ
// như "không có kết quả". Task 719b: dựng bằng Command (cmdk) của shadcn, bộ cũ đã xóa; chưa gõ thì gợi ý "Đi tới màn".
// H1: ↑ ↓ chọn dòng, Enter mở, dòng đầu chọn sẵn; Enter khi kết quả chưa khớp chữ đang gõ là "tìm ngay", không mở dòng cũ.
import { useQuery } from "@tanstack/react-query";
import { FileTextIcon, ShirtIcon, UserIcon, type LucideIcon } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { listCustomers, listOrders, listProducts } from "../api";
import type { Grant } from "../api";
import { unwrap } from "../app/errors";
import { menuItemFor } from "../app/menu";
import { canSee, type Screen } from "../app/nav";
import { queryKey } from "../app/queryClient";
import { MENU_ICON } from "./icons";

export const SEARCH_LIMIT = 5;
/** Số ký tự tối thiểu trước khi gọi API (một chữ cái khớp gần hết kho). */
export const SEARCH_MIN = 2;
/** Tìm sau khi ngừng gõ 0,3 giây; Enter tìm ngay. */
export const SEARCH_DEBOUNCE_MS = 300;
export const TEXT_SEARCH_TITLE = "Tìm mọi thứ";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();

/** Màn trên menu có tên chứa chuỗi gõ (không phân biệt dấu, hoa thường). */
export function matchScreens(screens: readonly Screen[], q: string): Screen[] {
  const t = plain(q.trim());
  if (t === "") return [];
  return screens.filter((s) => plain(s.label).includes(t)).slice(0, SEARCH_LIMIT);
}

/** Gợi ý khi chưa gõ: màn đầu của mỗi mục menu, theo thứ tự menu. */
export function firstScreens(screens: readonly Screen[]): Screen[] {
  const seen = new Set<string>();
  return screens.filter((s) => {
    const key = menuItemFor(s) ?? s.group;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface SearchPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Các màn đang thấy trên menu (đã lọc quyền). */
  screens: readonly Screen[];
  /** Mọi màn của khung, để biết quyền xem đơn, khách, mẫu. */
  allScreens: readonly Screen[];
  grants: readonly Grant[];
}

/** Tên khu của một màn, hiện sau tên màn ("Vai trò · Cài đặt") để phân biệt hai màn cùng tên. */
function screenGroupText(s: Screen): string {
  const key = menuItemFor(s);
  return key === "settings" ? "Cài đặt" : s.group;
}

function screenIcon(s: Screen): LucideIcon {
  const key = menuItemFor(s);
  return key === null ? FileTextIcon : MENU_ICON[key];
}

function mayOpen(allScreens: readonly Screen[], grants: readonly Grant[], path: string): boolean {
  const s = allScreens.find((x) => x.path === path);
  return s !== undefined && canSee(grants, s);
}

/** Hộp chỉ dựng phần thân khi mở, nên chữ gõ mất khi đóng và không gọi API lúc đóng. */
export function SearchPalette({ open, onClose, ...rest }: SearchPaletteProps) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={TEXT_SEARCH_TITLE}
      description="Gõ mã đơn, 4 số cuối SĐT, tên khách, mã mẫu hoặc tên màn"
      className="sm:max-w-xl"
    >
      {open && <PaletteBody onClose={onClose} {...rest} />}
    </CommandDialog>
  );
}

interface Row {
  to: string;
  text: string;
  sub?: string;
}

function PaletteBody({ onClose: close, screens, allScreens, grants }: Omit<SearchPaletteProps, "open">) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      setTerm(q.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
    };
  }, [q]);
  const ready = term.length >= SEARCH_MIN;
  const orders = useQuery({
    queryKey: queryKey("search.orders", term),
    queryFn: () => unwrap(listOrders({ query: { q: term, limit: SEARCH_LIMIT } })),
    enabled: ready && mayOpen(allScreens, grants, "/don"),
  });
  const customers = useQuery({
    queryKey: queryKey("search.customers", term),
    queryFn: () => unwrap(listCustomers({ query: { q: term, limit: SEARCH_LIMIT } })),
    enabled: ready && mayOpen(allScreens, grants, "/khach"),
  });
  const products = useQuery({
    queryKey: queryKey("search.products", term),
    queryFn: () => unwrap(listProducts({ query: { q: term, limit: SEARCH_LIMIT } })),
    enabled: ready && mayOpen(allScreens, grants, "/san-pham"),
  });
  const groups: { title: string; icon: LucideIcon; failed: boolean; loading: boolean; rows: Row[] }[] = [
    {
      title: "Đơn hàng",
      icon: MENU_ICON.orders,
      failed: orders.isError,
      loading: orders.isFetching,
      rows: (orders.data?.items ?? []).slice(0, SEARCH_LIMIT).map((o) => ({
        to: `/don/${o.id}`,
        text: o.code,
        sub: [o.customerName, o.shipPhone === undefined ? "" : `…${o.shipPhone.slice(-4)}`]
          .filter((x) => x !== "")
          .join(" · "),
      })),
    },
    {
      title: "Khách hàng",
      icon: UserIcon,
      failed: customers.isError,
      loading: customers.isFetching,
      rows: (customers.data?.items ?? []).slice(0, SEARCH_LIMIT).map((c) => ({
        to: `/khach/${c.id}`,
        text: c.fullName,
        sub: c.code,
      })),
    },
    {
      title: "Mẫu sản phẩm",
      icon: ShirtIcon,
      failed: products.isError,
      loading: products.isFetching,
      rows: (products.data?.items ?? []).slice(0, SEARCH_LIMIT).map((p) => ({
        to: `/san-pham/${p.id}`,
        text: p.name,
        sub: p.code,
      })),
    },
  ];
  const typed = q.trim();
  const pages = typed === "" ? firstScreens(screens) : matchScreens(screens, term);
  const shown = ready ? groups.filter((g) => g.rows.length > 0 || g.failed) : [];
  const anyLoading = groups.some((g) => g.loading);
  const stale = typed !== term;
  const empty = ready && !stale && !anyLoading && pages.length === 0 && shown.length === 0;
  // Dòng đang chọn: giữ khi danh sách không đổi, đổi chữ tìm thì về dòng đầu (H1: dòng đầu chọn sẵn).
  const flat = [...pages.map((p) => p.path), ...shown.flatMap((g) => (g.failed ? [] : g.rows.map((r) => r.to)))];
  const listKey = typed === "" ? "" : term;
  const [pick, setPick] = useState({ key: "", value: "" });
  const value = pick.key === listKey && flat.includes(pick.value) ? pick.value : (flat[0] ?? "");
  const go = (to: string) => {
    close();
    void navigate(to);
  };
  // Enter khi kết quả chưa theo kịp chữ đang gõ: tìm ngay thay vì mở dòng của lần tìm trước (H1). Dòng đang hiện luôn
  // là của chữ đang tìm (đang tải thì nhóm đó chưa có dòng), nên đang tải vẫn mở được dòng đã có.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && stale) {
      e.preventDefault();
      setTerm(typed);
    }
  };
  return (
    <Command
      shouldFilter={false}

      value={value}
      onValueChange={(v) => {
        setPick({ key: listKey, value: v });
      }}
      onKeyDown={onKeyDown}
    >
      <CommandInput
        value={q}
        onValueChange={setQ}
        placeholder="Mã đơn, 4 số cuối SĐT, tên khách, mã mẫu, tên màn"
        aria-label="Tìm đơn, khách, mã…"
        className="h-10 text-base"
      />
      <CommandList className="max-h-96 p-1">
        {typed.length > 0 && typed.length < SEARCH_MIN && (
          <p className="px-3 py-2 text-sm text-muted-foreground">{`Gõ thêm ít nhất ${String(SEARCH_MIN)} ký tự.`}</p>
        )}
        {pages.length > 0 && (
          <CommandGroup heading={typed === "" ? "Đi tới màn" : "Màn hình"}>
            {pages.map((s) => {
              const Icon = screenIcon(s);
              return (
                <CommandItem
                  key={s.path}
                  value={s.path}
                  onSelect={() => {
                    go(s.path);
                  }}
                >
                  <Icon className="text-muted-foreground" />
                  <span>{s.label}</span>
                  <span className="ml-auto text-xs text-muted-foreground" aria-hidden="true">
                    {screenGroupText(s)}
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        {shown.map((g) => (
          <div key={g.title}>
            <CommandSeparator />
            <CommandGroup heading={g.title}>
              {g.failed ? (
                <p role="alert" className="px-2 py-1.5 text-sm text-destructive">
                  {`Không tìm được ${g.title.toLowerCase()}. Thử lại sau.`}
                </p>
              ) : (
                g.rows.map((r) => (
                  <CommandItem
                    key={r.to}
                    value={r.to}
                    onSelect={() => {
                      go(r.to);
                    }}
                  >
                    <g.icon className="text-muted-foreground" />
                    <span className="font-medium">{r.text}</span>
                    {r.sub !== undefined && r.sub !== "" && (
                      <span className="ml-auto truncate text-xs text-muted-foreground">{r.sub}</span>
                    )}
                  </CommandItem>
                ))
              )}
            </CommandGroup>
          </div>
        ))}
        {ready && anyLoading && (
          <p className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
            <Spinner /> Đang tìm…
          </p>
        )}
        {empty && (
          <div className="px-3 py-6 text-center">
            <p className="text-sm">{`Không thấy gì khớp "${term}".`}</p>
            <p className="text-xs text-muted-foreground">Thử 4 số cuối SĐT hoặc tên không dấu.</p>
          </div>
        )}
      </CommandList>
      <div className="flex items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> chọn
        </span>
        <span>
          <Kbd>Enter</Kbd> mở
        </span>
        <span>
          <Kbd>Esc</Kbd> đóng
        </span>
      </div>
    </Command>
  );
}
