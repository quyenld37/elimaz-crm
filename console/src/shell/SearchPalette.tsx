// Ô tìm mọi thứ (HV9 của docs/mockups/ux-2911/man-chinh.html, ⌘K / Ctrl K): gõ mã đơn, 4 số cuối SĐT, tên khách, mã mẫu
// rồi bấm dòng để nhảy thẳng tới; gõ tên màn để đi tới màn. Chỉ tìm loại mà người dùng có quyền xem màn (API vẫn kiểm
// quyền thật). Lỗi tải hiện riêng, không vẽ như "không có kết quả".
// H1 (docs/mockups/ux-2911/nhom-he-thong.html mục 1): ↑ ↓ chọn dòng, Enter mở, dòng đầu chọn sẵn; Enter ngay sau khi gõ
// vẫn là "tìm ngay" của ô tìm, chỉ mở dòng khi kết quả đã khớp chữ đang gõ.
import { Kbd } from "@/components/ui/kbd";
import { useQuery } from "@tanstack/react-query";
import { useState, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router";
import { listCustomers, listOrders, listProducts } from "../api";
import { unwrap } from "../app/errors";
import { menuItemFor } from "../app/menu";
import { canSee, type Screen } from "../app/nav";
import { queryKey } from "../app/queryClient";
import type { Grant } from "../api";
import { Dialog, SearchField } from "../ui";

export const SEARCH_LIMIT = 5;
/** Số ký tự tối thiểu trước khi gọi API (một chữ cái khớp gần hết kho). */
export const SEARCH_MIN = 2;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();

/** Màn trên menu có tên chứa chuỗi gõ (không phân biệt dấu, hoa thường). */
export function matchScreens(screens: readonly Screen[], q: string): Screen[] {
  const t = plain(q.trim());
  if (t === "") return [];
  return screens.filter((s) => plain(s.label).includes(t)).slice(0, SEARCH_LIMIT);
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

function mayOpen(allScreens: readonly Screen[], grants: readonly Grant[], path: string): boolean {
  const s = allScreens.find((x) => x.path === path);
  return s !== undefined && canSee(grants, s);
}

/** Ô tìm trong hộp: chỉ dựng khi hộp mở, nên chữ gõ mất khi đóng và không gọi API lúc đóng. */
export function SearchPalette({ open, onClose, ...rest }: SearchPaletteProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Tìm mọi thứ" tone="plain">
      <PaletteBody onClose={onClose} {...rest} />
    </Dialog>
  );
}

function PaletteBody({ onClose: close, screens, allScreens, grants }: Omit<SearchPaletteProps, "open">) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  // Dòng đang chọn theo vị trí; đổi chữ tìm thì về dòng đầu (so khi vẽ, không cần effect).
  const [pick, setPick] = useState<{ term: string; at: number }>({ term: "", at: 0 });
  const term = q.trim();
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
  const pages = matchScreens(screens, term);
  const groups: {
    title: string;
    failed: boolean;
    loading: boolean;
    rows: { to: string; text: string; sub?: string }[];
  }[] = [
    {
      title: "Đơn hàng",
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
      failed: products.isError,
      loading: products.isFetching,
      rows: (products.data?.items ?? []).slice(0, SEARCH_LIMIT).map((p) => ({
        to: `/san-pham/${p.id}`,
        text: p.name,
        sub: p.code,
      })),
    },
  ];
  const shown = groups.filter((g) => g.rows.length > 0 || g.failed);
  const anyLoading = groups.some((g) => g.loading);
  const empty = ready && !anyLoading && pages.length === 0 && shown.length === 0;
  // Mọi dòng bấm được theo thứ tự vẽ: màn hình trước, rồi từng nhóm.
  const flat = [...pages.map((s) => s.path), ...shown.flatMap((g) => (g.failed ? [] : g.rows.map((r) => r.to)))];
  const at = pick.term === term ? Math.min(pick.at, Math.max(flat.length - 1, 0)) : 0;
  const move = (next: number) => {
    setPick({ term, at: Math.min(Math.max(next, 0), flat.length - 1) });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (flat.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(at + (e.key === "ArrowDown" ? 1 : -1));
    } else if (
      e.key === "Enter" &&
      !anyLoading &&
      e.target instanceof HTMLInputElement &&
      e.target.value.trim() === term
    ) {
      const to = flat[at];
      if (to === undefined) return;
      e.preventDefault();
      close();
      void navigate(to);
    }
  };
  const rowProps = (to: string) => {
    const i = flat.indexOf(to);
    return {
      "data-active": i === at ? "true" : undefined,
      "aria-current": i === at ? ("true" as const) : undefined,
      onMouseEnter: () => {
        if (i >= 0) setPick({ term, at: i });
      },
    };
  };
  return (
    <div className="kpal" onKeyDown={onKeyDown}>
      <SearchField
        label="Tìm đơn, khách, mã…"
        placeholder="Mã đơn, 4 số cuối SĐT, tên khách, mã mẫu, tên màn"
        onSearch={setQ}
      />
      {term.length > 0 && term.length < SEARCH_MIN && (
        <p className="muted">{`Gõ thêm ít nhất ${String(SEARCH_MIN)} ký tự.`}</p>
      )}
      {pages.length > 0 && (
        <section aria-label="Màn hình">
          <h3 className="kpal-h">Màn hình</h3>
          <ul className="kpal-list">
            {pages.map((s) => (
              <li key={s.path}>
                <Link to={s.path} onClick={close} {...rowProps(s.path)}>
                  {s.label}
                  <span className="muted" aria-hidden="true">{` · ${screenGroupText(s)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3 className="kpal-h">{g.title}</h3>
          {g.failed ? (
            <p role="alert">{`Không tìm được ${g.title.toLowerCase()}. Thử lại sau.`}</p>
          ) : (
            <ul className="kpal-list">
              {g.rows.map((r) => (
                <li key={r.to}>
                  <Link to={r.to} onClick={close} {...rowProps(r.to)}>
                    <b>{r.text}</b>
                    {r.sub !== undefined && r.sub !== "" && <span className="muted">{` ${r.sub}`}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {anyLoading && <p className="muted">Đang tìm…</p>}
      {empty && (
        <>
          <p className="muted">{`Không thấy gì khớp "${term}".`}</p>
          <p className="small muted">Thử 4 số cuối SĐT hoặc tên không dấu.</p>
        </>
      )}
      {flat.length > 0 && (
        <p className="small muted kpal-keys">
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> chọn · <Kbd>Enter</Kbd> mở · <Kbd>Esc</Kbd> đóng · Tối đa {SEARCH_LIMIT} dòng mỗi
          nhóm
        </p>
      )}
    </div>
  );
}
