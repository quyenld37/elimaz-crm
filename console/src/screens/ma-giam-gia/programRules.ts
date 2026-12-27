// Luật của màn Coupon: chữ mô tả mức giảm, số tiền giảm, menu dòng, ngày.
import { formatCount, formatDate, formatMoney } from "../../shared/khung";
import type { CodeState, Program, ProgramState, ProgramTab, Terms } from "./programApi";

export const TABS: readonly { key: ProgramTab; text: string }[] = [
  { key: "all", text: "Tất cả" },
  { key: "running", text: "Đang khuyến mại" },
  { key: "upcoming", text: "Sắp khuyến mại" },
  { key: "disabled", text: "Chưa kích hoạt" },
  { key: "ended", text: "Ngừng khuyến mại" },
];
export const STATE_TEXT: Readonly<Record<ProgramState, string>> = {
  running: "Đang khuyến mại",
  upcoming: "Sắp khuyến mại",
  disabled: "Chưa kích hoạt",
  ended: "Ngừng khuyến mại",
};
export const CODE_STATES: readonly CodeState[] = ["new", "used", "cancelled", "given"];
export const CODE_STATE_TEXT: Readonly<Record<CodeState, string>> = {
  new: "Mới",
  used: "Đã sử dụng",
  cancelled: "Đã bị hủy",
  given: "Đã tặng",
};

const PERCENT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

/** "10%" hoặc "50.000đ". */
export const valueText = (t: Pick<Terms, "discountKind" | "value">) =>
  t.discountKind === "percent" ? `${PERCENT.format(t.value / 100)}%` : formatMoney(t.value);

/** "Giảm 10%, tối đa 50.000đ, đơn từ 300.000đ". */
export function describeTerms(t: Terms): string {
  return [
    `Giảm ${valueText(t)}`,
    ...(t.discountKind === "percent" && t.maxDiscount !== undefined ? [`tối đa ${formatMoney(t.maxDiscount)}`] : []),
    t.minSubtotal > 0 ? `đơn từ ${formatMoney(t.minSubtotal)}` : "mọi đơn",
  ].join(", ");
}

/** Tiền giảm cho đơn có tiền hàng `base`; cùng luật với amountOf của máy chủ (internal/modules/promotion/evaluate.go). */
export function discountOf(t: Terms, base: number): number {
  if (base < t.minSubtotal) return 0;
  if (t.discountKind === "fixed") return Math.min(t.value, base);
  const d = Number((BigInt(base) * BigInt(t.value)) / 10_000n);
  return t.maxDiscount === undefined ? d : Math.min(d, t.maxDiscount);
}

export type RowAction = "edit" | "disable" | "enable" | "delete";

/** Đợt do website tạo thì website quản lý. Mã đã dùng hay đã tặng thì chỉ tắt được, không xóa. */
export function rowActions(p: Program): RowAction[] {
  if (p.purpose !== "manual") return [];
  return [
    "edit",
    p.status === "disabled" ? "enable" : "disable",
    ...(p.usedCount === 0 && p.givenCount === 0 ? (["delete"] as const) : []),
  ];
}

/** Ngày cuối còn dùng được mã, từ mốc hết hạn (không tính chính mốc đó). */
export const lastDay = (validTo: string) => formatDate(new Date(Date.parse(validTo) - 1));

/** Mã của mã lẻ; tiền tố và số mã của đợt. */
export const codeText = (p: Program) =>
  p.code ?? (p.prefix === "" ? `${formatCount(p.quantity)} mã` : `${p.prefix}… · ${formatCount(p.quantity)} mã`);
