// Luật của màn Flash sale (plan docs/plan/khuyen-mai.md việc 7): nút theo trạng thái, kiểm form, bảng thiếu hàng. Máy chủ
// kiểm lại mọi luật.
import type { FlashItem, FlashSaleInput, FlashSaleStatus, FlashSaleSummary, FlashShortage } from "../../api";
import { ApiError } from "../../app/errors";
import { DAY_MS, formatMoney, moneyInput, parseMoney, vnLocal, vnMoment } from "../../shared/khung";

export const NAME_MAX = 120;
export const SLOT_MAX = 20_000;

export type FlashTab = "all" | FlashSaleStatus;
export const STATUS_TEXT: Readonly<Record<FlashSaleStatus, string>> = {
  draft: "Nháp",
  scheduled: "Đã lên lịch",
  open: "Đang mở",
  closed: "Đã đóng",
};
export const TABS: readonly { key: FlashTab; text: string }[] = [
  { key: "all", text: "Tất cả" },
  { key: "open", text: STATUS_TEXT.open },
  { key: "scheduled", text: STATUS_TEXT.scheduled },
  { key: "draft", text: STATUS_TEXT.draft },
  { key: "closed", text: STATUS_TEXT.closed },
];

/** edit: tên, giờ; items: thêm, sửa, bỏ món; slots: thêm suất. Lên lịch rồi thì không sửa giá. */
export type SaleAction = "edit" | "items" | "schedule" | "delete" | "slots" | "close";
export function saleActions(status: FlashSaleStatus): readonly SaleAction[] {
  if (status === "draft") return ["edit", "items", "schedule", "delete"];
  return status === "closed" ? [] : ["slots", "close"];
}

/** Số cái sẽ giữ riêng khi lên lịch. */
export const totalUnits = (items: readonly Pick<FlashItem, "quantity">[]) => items.reduce((n, i) => n + i.quantity, 0);
/** Còn thiếu mấy cái để giữ đủ số suất. */
export const stockShort = (i: Pick<FlashItem, "quantity" | "sellable">) => Math.max(0, i.quantity - i.sellable);

export interface SaleDraft {
  name: string;
  fromDay: string;
  fromTime: string;
  toDay: string;
  toTime: string;
}
export const EMPTY_SALE: SaleDraft = { name: "", fromDay: "", fromTime: "20:00", toDay: "", toTime: "21:00" };
export function saleDraft(s: FlashSaleSummary): SaleDraft {
  const [from, to] = [vnLocal(s.startsAt), vnLocal(s.endsAt)];
  return {
    name: s.name,
    fromDay: from.slice(0, 10),
    fromTime: from.slice(11, 16),
    toDay: to.slice(0, 10),
    toTime: to.slice(11, 16),
  };
}
export function saleErrors(d: SaleDraft): Partial<Record<"name" | "from" | "to", string>> {
  const e: Partial<Record<"name" | "from" | "to", string>> = {};
  if (d.name.trim() === "") e.name = "Nhập tên đợt";
  const from = vnMoment(d.fromDay, d.fromTime);
  const to = vnMoment(d.toDay, d.toTime);
  if (from === null) e.from = "Chọn ngày mở";
  if (to === null) e.to = "Chọn ngày đóng";
  else if (from !== null) {
    const long = Date.parse(to) - Date.parse(from);
    if (long <= 0) e.to = "Phải sau giờ mở";
    else if (long > 7 * DAY_MS) e.to = "Một đợt dài nhất 7 ngày";
  }
  return e;
}
export const saleInput = (d: SaleDraft): FlashSaleInput => ({
  name: d.name.trim(),
  startsAt: vnMoment(d.fromDay, d.fromTime) ?? "",
  endsAt: vnMoment(d.toDay, d.toTime) ?? "",
});

export interface ItemDraft {
  price: string;
  quantity: string;
  limit: string;
  hold: string;
}
export type ItemErrors = Partial<Record<keyof ItemDraft, string>>;
export const EMPTY_ITEM: ItemDraft = { price: "", quantity: "", limit: "1", hold: "10" };
export const itemDraft = (i: FlashItem): ItemDraft => ({
  price: moneyInput(i.salePrice),
  quantity: String(i.quantity),
  limit: String(i.perCustomerLimit),
  hold: String(i.holdMinutes),
});

const whole = (s: string) => (/^\d{1,6}$/u.test(s.trim()) ? Number(s) : NaN);
export const between = (s: string, min: number, max: number) => whole(s) >= min && whole(s) <= max;

/** `listPrices`: giá thường của các màu, size đang đặt chung một giá. */
export function itemErrors(d: ItemDraft, listPrices: readonly number[]): ItemErrors {
  const e: ItemErrors = {};
  const price = parseMoney(d.price) ?? 0;
  const lowest = Math.min(...listPrices);
  if (price <= 0) e.price = "Nhập giá flash";
  else if (price >= lowest) e.price = `Phải thấp hơn giá thường ${formatMoney(lowest)}`;
  if (!between(d.quantity, 1, SLOT_MAX)) e.quantity = "Từ 1 đến 20.000 suất";
  if (!between(d.limit, 1, 10)) e.limit = "Từ 1 đến 10";
  if (!between(d.hold, 5, 30)) e.hold = "Từ 5 đến 30 phút";
  return e;
}
/** Thân gửi của ô đã hết lỗi. */
export const readItem = (d: ItemDraft) => ({
  salePrice: parseMoney(d.price) ?? 0,
  quantity: whole(d.quantity),
  perCustomerLimit: whole(d.limit),
  holdMinutes: whole(d.hold),
});

function isShortage(v: unknown): v is FlashShortage {
  if (typeof v !== "object" || v === null) return false;
  return (
    "variantId" in v &&
    typeof v.variantId === "string" &&
    "sku" in v &&
    typeof v.sku === "string" &&
    "need" in v &&
    typeof v.need === "number" &&
    "sellable" in v &&
    typeof v.sellable === "number"
  );
}
/** Các món thiếu hàng của lỗi lên lịch, thêm suất; lỗi khác thì rỗng. */
export function shortagesOf(e: unknown): FlashShortage[] {
  const raw = e instanceof ApiError && e.code === "insufficient_stock" ? e.details.shortages : undefined;
  return Array.isArray(raw) && raw.every(isShortage) ? raw : [];
}
