// Cột của báo cáo Đơn hàng → Theo kênh bán và nguồn: bốn nhóm, tên và thứ tự như Nhanh (plan docs/plan/bao-cao.md
// việc 3). Cột shop đang tắt trên Nhanh và cột VAT chỉ có trong nút Cột, có ổ khóa.
import type { OrderSourceFunnelRow } from "../../../api";
import type { ColumnSpec, LaterColumn } from "../../../shared/khung";
import { KEPT_COLS, LOST_COLS, STATUS_COLS, type StatusCol } from "../../../shared/orderReport";

export type GroupKey = "created" | "lost" | "net" | "delivered";
export const SOURCE_GROUPS: readonly { key: GroupKey; text: string; cols: readonly StatusCol[] }[] = [
  { key: "created", text: "Đơn tạo", cols: STATUS_COLS },
  { key: "lost", text: "Đơn hoàn hủy", cols: LOST_COLS },
  { key: "net", text: "Đơn tạo − Hoàn hủy", cols: KEPT_COLS },
  { key: "delivered", text: "Đơn thành công", cols: ["delivered"] },
];

/** Cột Doanh thu của một nhóm: như Nhanh, đã trừ hàng khách trả; Đơn hoàn hủy giữ nguyên. */
export function groupRevenue(row: OrderSourceFunnelRow, group: GroupKey): number {
  if (group === "lost") return row.lost.amount;
  return row[group].amount - (group === "delivered" ? row.deliveredReturns : row.createdReturns);
}

export type Part = "orders" | "orderShare" | "amount" | "amountShare";

export interface SourceColumn extends ColumnSpec {
  head?: string;
  group?: string;
  value?: { group: GroupKey; part: Part };
}

const built: SourceColumn[] = [
  { id: "channel", label: "Kênh bán", width: 112, locked: true, pin: "start" },
  { id: "source", label: "Nguồn", width: 120 },
];
const later: LaterColumn[] = [];

for (const g of SOURCE_GROUPS) {
  const add = (part: Part, head: string, label: string, width: number) => {
    built.push({
      id: `${g.key}.${part}`,
      label: `${g.text}: ${label}`,
      head,
      group: g.text,
      width,
      locked: true,
      value: { group: g.key, part },
    });
  };
  const lock = (after: Part, ...names: string[]) => {
    for (const n of names) later.push({ after: `${g.key}.${after}`, label: `${g.text}: ${n}` });
  };
  add("orders", "Đơn", "Đơn", 80);
  add("orderShare", "%", "% đơn", 72);
  lock("orderShare", "SP", "TB SP/Đơn", "Giá trị TB");
  add("amount", "Doanh thu", "Doanh thu", 136);
  lock("amount", "VAT", "Doanh thu + VAT");
  add("amountShare", "%", "% doanh thu", 72);
  lock("amountShare", "Chiết khấu", "% chiết khấu", "Giá vốn", "Lợi nhuận");
}
built.push({ id: "share", label: "%", width: 72, locked: true }, { id: "cvr", label: "CVR", width: 80, locked: true });
later.push(
  { after: "cvr", label: "Doanh thu + Trả: Đơn tạo" },
  { after: "cvr", label: "Doanh thu + Trả: Đơn thành công" },
);

export const sourceColumns: readonly SourceColumn[] = built;
export const sourceLater: readonly LaterColumn[] = later;
