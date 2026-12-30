// Bộ lọc dùng chung của hai tab ở /kho/phieu, nằm trong đường link; ô ID thì không.
import { useState } from "react";
import { useSearchParams } from "react-router";
import type { ListStockMovesData } from "../../api";
import { useNow } from "../../app/useNow";
import {
  type Choice,
  DAY_MS,
  patchParams,
  type Range,
  RANGES,
  RANGE_TEXT,
  SIZES,
  pageNav,
  rangeQuery,
  useDebounced,
  vnMidnight,
} from "../../shared/khung";
import { MOVE_SOURCE_TEXT, type MoveSource } from "../../shared/moveLine";

export type MoveQuery = NonNullable<ListStockMovesData["query"]>;

export const DEFAULT_RANGE: Range = "30d";
export const CODE_MAX = 64;

export const DIRECTIONS = [
  { id: "nhap", label: "Nhập", value: "in" },
  { id: "xuat", label: "Xuất", value: "out" },
] as const;

const SOURCES: readonly MoveSource[] = ["delivery", "supplier", "stocktake", "other"];
export const KIND_OPTIONS: readonly Choice[] = [
  ...SOURCES.map((s) => ({ id: s, label: MOVE_SOURCE_TEXT[s] })),
  // "Bán lẻ", "Trả hàng": kiểu phiếu của hóa đơn quầy (kenh-ban.md, việc A8). StockMoveSource của API chưa có hai kiểu
  // này nên còn khóa; máy chủ thêm ở việc A9 thì chuyển lên SOURCES.
  ...[
    "Bán lẻ",
    "Trả hàng",
    "Chuyển kho",
    "Tặng kèm (Bán lẻ)",
    "Bán sỉ",
    "Bảo hành",
    "Sửa chữa",
    "Linh kiện",
    "Combo",
  ].map((label) => ({ id: label, label, locked: true })),
];

/** Bộ lọc trong đường link; đổi bộ lọc không thêm một bước "quay lại". */
export function useFilters() {
  const [sp, setSp] = useSearchParams();
  const set = (patch: Record<string, string>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };
  return {
    set,
    /** Tab Sản phẩm xuất nhập kho (việc 9). */
    products: sp.get("tab") === "san-pham",
    warehouse: sp.get("kho") ?? "",
    direction: DIRECTIONS.find((d) => d.id === sp.get("loai")),
    source: SOURCES.find((s) => s === sp.get("kieu")),
    range: RANGES.find((r) => r === sp.get("ky")) ?? DEFAULT_RANGE,
    size: SIZES.find((s) => s === sp.get("dong")) ?? "50",
    /** Lọc theo một sản phẩm (tab Sản phẩm xuất nhập kho); variant: đúng một màu, size. */
    product: sp.get("product") ?? "",
    variant: sp.get("variant") ?? "",
    /** Phiếu đang xem. */
    viewing: sp.get("xem") ?? "",
    /** Phiếu đang sửa. */
    editing: sp.get("sua") ?? "",
    /** Đang lập phiếu nhập hay xuất. */
    adding: DIRECTIONS.find((d) => d.id === sp.get("moi"))?.value,
  };
}
export type Filters = ReturnType<typeof useFilters>;
export const NO_FILTER = { kho: "", loai: "", kieu: "", ky: "", product: "", variant: "" };

/**
 * Máy chủ không gửi `from` thì chỉ trả 30 ngày, dài nhất 366 ngày: "Mọi ngày" là 365 ngày gần nhất (chừa một ngày cho
 * giờ máy lệch).
 */
export const moveRange = (r: Range, today: number) =>
  r === "all" ? { createdFrom: new Date(today - 364 * DAY_MS).toISOString() } : rangeQuery(r, today);

/** Tham số gửi máy chủ theo bộ lọc. Gõ ID thì tìm mọi ngày. */
export function useMoveFilter(f: Filters, code: string) {
  const codeQ = useDebounced(code.trim());
  const today = vnMidnight(useNow(), 0);
  const { createdFrom: from, createdTo: to } = codeQ === "" ? moveRange(f.range, today) : {};
  const filter: Omit<MoveQuery, "limit" | "cursor"> = {
    ...(codeQ === "" ? {} : { code: codeQ }),
    ...(f.warehouse === "" ? {} : { warehouseId: f.warehouse }),
    ...(f.direction === undefined ? {} : { direction: f.direction.value }),
    ...(f.source === undefined ? {} : { source: f.source }),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  };
  return { filter, codeQ };
}

/** Trang thuộc về một bộ lọc: đổi bộ lọc là về trang đầu. */
export function useMovePages(f: Filters, filter: object) {
  const filterKey = JSON.stringify([filter, f.size]);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const size = Number(f.size);
  return {
    filterKey,
    cursor,
    paging: { limit: size, ...(cursor === undefined ? {} : { cursor }) },
    from: (count: number) => ({ from: cursors.length * size + 1, to: cursors.length * size + count }),
    nav: (next: string | undefined) =>
      pageNav(cursors, next, (c) => {
        setAt({ key: filterKey, cursors: c });
      }),
  };
}

/** Chip của các bộ lọc đang khác mặc định; `key` là tham số xóa đi khi bấm. */
export function filterChips(f: Filters, warehouses: readonly Choice[], codeQ: string) {
  return [
    f.warehouse !== "" && {
      key: "kho",
      text: warehouses.find((s) => s.id === f.warehouse)?.label ?? "Kho đã chọn",
    },
    f.direction !== undefined && { key: "loai", text: `Loại: ${f.direction.label}` },
    f.source !== undefined && { key: "kieu", text: `Kiểu: ${MOVE_SOURCE_TEXT[f.source]}` },
    f.range !== DEFAULT_RANGE && codeQ === "" && { key: "ky", text: RANGE_TEXT[f.range] },
  ].filter((x) => x !== false);
}
