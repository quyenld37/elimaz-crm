// Phép tính của báo cáo Đơn hàng theo trạng thái và theo kênh bán (plan docs/plan/bao-cao.md việc 3).
import { STATUS_COLS, STATUS_GROUPS, type StatusCol, type StatusGroupKey } from "../../../shared/orderReport";
import type { Cell, StatusRow } from "../pendingApi";
import { addDays } from "../period";
import { ratio } from "../reportRules";

type Cells = Readonly<Record<StatusCol, Cell>>;

export function sumCells(cells: readonly Cell[]): Cell {
  return cells.reduce((a, c) => ({ orders: a.orders + c.orders, amount: a.amount + c.amount }), {
    orders: 0,
    amount: 0,
  });
}

/** 17 trạng thái gộp thành 7 cột rút gọn. */
export function compact(cells: Cells): Record<StatusGroupKey, Cell> {
  const of = (k: StatusGroupKey) => sumCells(STATUS_GROUPS[k].cols.map((c) => cells[c]));
  return {
    confirm: of("confirm"),
    pack: of("pack"),
    ship: of("ship"),
    failed: of("failed"),
    done: of("done"),
    cancel: of("cancel"),
    return: of("return"),
  };
}

/** Cột Tổng: số đơn cộng mọi trạng thái; tiền bỏ cả nhóm Hủy và cả nhóm Chuyển hoàn (con số thật của Nhanh). */
export function rowTotal(cells: Cells): Cell {
  const c = compact(cells);
  return {
    orders: sumCells(STATUS_COLS.map((k) => cells[k])).orders,
    amount: sumCells([c.confirm, c.pack, c.ship, c.failed, c.done]).amount,
  };
}

/** Tỷ lệ chuyển đổi: đơn thành công chia đơn tạo. */
export function cvr(delivered: number, created: number): number | null {
  return ratio(delivered, created);
}

/** Một dòng không có đơn nào. */
function zeroCells(): Cells {
  const z = { orders: 0, amount: 0 };
  return {
    new: z,
    awaiting: z,
    confirmed: z,
    out_of_stock: z,
    transfer: z,
    packing: z,
    packed: z,
    awaiting_pickup: z,
    shipping: z,
    delivered: z,
    failed: z,
    cancel_customer: z,
    cancel_system: z,
    cancel_carrier: z,
    returning: z,
    return_confirm: z,
    returned: z,
  };
}

/** Đủ mỗi ngày (hay tháng) của kỳ một dòng, mới nhất trước; ngày không có đơn là 0. */
export function fillStatus(
  rows: readonly StatusRow[],
  from: string,
  to: string,
  group: "day" | "month",
  label: (key: string) => string,
): StatusRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const keys = new Set<string>();
  for (let d = to; d >= from; d = addDays(d, -1)) keys.add(group === "month" ? d.slice(0, 7) : d);
  return [...keys].map((key) => ({ cells: byKey.get(key)?.cells ?? zeroCells(), key, label: label(key) }));
}
