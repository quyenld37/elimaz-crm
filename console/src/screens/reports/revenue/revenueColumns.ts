// 19 cột của báo cáo Doanh thu → Theo thời gian, đúng tên và thứ tự của Nhanh (plan docs/plan/bao-cao.md việc 2).
import type { ColumnSpec } from "../../../shared/khung";
import type { MoneyField } from "../reportRules";

export interface RevenueColumn extends ColumnSpec {
  /** Chưa làm: chỉ hiện trong bảng chọn cột, có ổ khóa. */
  later?: boolean;
  /** Số của cột; cột "#" và "Thời gian" không có. */
  field?: MoneyField;
}

const WIDTH = 136;
const money = (id: string, label: string, field: MoneyField, more: Partial<RevenueColumn> = {}): RevenueColumn => ({
  id,
  label,
  field,
  width: WIDTH,
  ...more,
});
const later = (id: string, label: string): RevenueColumn => ({ id, label, width: WIDTH, later: true });

export const revenueColumns: readonly RevenueColumn[] = [
  { id: "no", label: "#", width: 44, fixed: true },
  { id: "time", label: "Thời gian", width: 112, locked: true, pin: "start" },
  money("placed", "Đơn đặt", "placed", { optional: true }),
  later("placedVat", "VAT"),
  later("placedWithVat", "Đơn đặt + VAT"),
  money("delivered", "Đơn thành công", "delivered"),
  later("retail", "Bán lẻ"),
  later("wholesale", "Bán sỉ"),
  later("bhmr", "BHMR"),
  // Mở khi đơn trả hàng có phí (Đơn hàng PR 6, chủ shop 25/12); lúc đó Lợi nhuận cộng thêm phí này.
  later("returnFee", "Phí trả hàng"),
  // Doanh số = bán trừ trả, chưa trừ chiết khấu: cùng số với Đơn thành công.
  money("sales", "Doanh số", "delivered", { optional: true }),
  money("discount", "Chiết khấu", "discount"),
  later("points", "Tiêu điểm"),
  money("revenue", "Doanh thu", "revenue", { locked: true }),
  later("vat", "VAT"),
  later("revenueWithVat", "Doanh thu + VAT"),
  later("expected", "Doanh thu dự kiến"),
  money("cost", "Giá vốn", "cost", { locked: true }),
  money("profit", "Lợi nhuận", "profit", { locked: true, width: 176 }),
];
