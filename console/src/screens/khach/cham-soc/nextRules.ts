// Chữ và luật của đợt 2 (docs/plan/cham-soc-khach.md, việc 6–9): Nhóm khách, Tặng mã, Chờ hàng, Báo cáo. Chỉ tính toán:
// máy chủ giả (qa/fakeChamSocNhom.ts) dùng chung nên không nhập component ở đây.
import type { CareCustomer, CareKind, CareRuleKey, CustomerStats, TagCondition } from "../../../api";

export type GroupField = TagCondition["field"];
export type GroupOp = TagCondition["op"];
export interface Discount {
  kind: "percent" | "amount";
  value: number;
}

export interface CareGroup {
  id: string;
  name: string;
  enabled: boolean;
  conditions: TagCondition[];
  /** Nhóm đang tắt: số khách sẽ vào nếu bật. */
  customerCount: number;
  /** Phần của nhóm trong tổng tiền đã mua của mọi khách, phần vạn. */
  revenueBp: number;
  discount: Discount;
  /** Không tặng mã cho nhóm này (Hay hoàn). */
  noGift?: boolean;
  /** Tên kịch bản đang dùng nhóm này: chưa xóa được. */
  usedBy?: string;
}
export type GroupInput = Pick<CareGroup, "name" | "enabled" | "conditions" | "discount">;

interface FieldText {
  text: string;
  unit: string;
  /** Số người dùng gõ nhân với số này thành số gửi máy chủ. */
  scale: number;
  say: (op: GroupOp, n: string) => string;
}
const orders = (what: string) => (op: GroupOp, n: string) => `${op === "gte" ? "từ" : "tối đa"} ${n} đơn${what}`;
export const FIELD_TEXT: Readonly<Record<GroupField, FieldText>> = {
  order_count: { text: "Số đơn", unit: "đơn", scale: 1, say: orders("") },
  delivered_count: { text: "Số đơn đã nhận", unit: "đơn", scale: 1, say: orders(" đã nhận") },
  returned_count: { text: "Số đơn hoàn", unit: "đơn", scale: 1, say: orders(" hoàn") },
  total_spent: {
    text: "Tổng chi",
    unit: "đ",
    scale: 1,
    say: (op, n) => `tổng chi ${op === "gte" ? "từ" : "tối đa"} ${n}đ`,
  },
  days_since_last_order: {
    text: "Số ngày chưa mua",
    unit: "ngày",
    scale: 1,
    say: (op, n) => (op === "gte" ? `từ ${n} ngày chưa mua` : `mua trong ${n} ngày`),
  },
  return_rate_bp: {
    text: "Tỷ lệ hoàn",
    unit: "%",
    scale: 100,
    say: (op, n) => `tỷ lệ hoàn ${op === "gte" ? "từ" : "tối đa"} ${n}%`,
  },
};
export const FIELDS: readonly GroupField[] = [
  "order_count",
  "delivered_count",
  "returned_count",
  "total_spent",
  "days_since_last_order",
  "return_rate_bp",
];
export const OP_TEXT: Readonly<Record<GroupOp, string>> = { gte: "Từ", lte: "Tối đa" };
export const MAX_CONDITIONS = 10;

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/gu, ".");
/** "Từ 2 đơn đã nhận, từ 90 ngày chưa mua". Từ 1 và tối đa 1 đơn thì viết gọn "đúng 1 đơn". */
export function conditionText(list: readonly TagCondition[]): string {
  const paired = (c: TagCondition, op: GroupOp) =>
    FIELD_TEXT[c.field].unit === "đơn" && list.some((x) => x.field === c.field && x.value === c.value && x.op === op);
  const said = list.flatMap((c) => {
    if (c.op === "lte" && paired(c, "gte")) return [];
    const text = FIELD_TEXT[c.field].say(c.op, grouped(c.value / FIELD_TEXT[c.field].scale));
    return [c.op === "gte" && paired(c, "lte") ? text.replace(/^từ/u, "đúng") : text];
  });
  const text = said.join(", ");
  return text.charAt(0).toLocaleUpperCase("vi") + text.slice(1);
}

/** Một dòng điều kiện đang gõ. */
export interface DraftCondition {
  key: number;
  field: GroupField;
  op: GroupOp;
  text: string;
}
/** Chữ trong ô thành số gửi máy chủ; undefined: chưa đúng. */
export function conditionValue(c: DraftCondition): number | undefined {
  const digits = c.text.replaceAll(".", "").trim();
  if (!/^\d{1,12}$/u.test(digits)) return undefined;
  const n = Number(digits);
  return c.field === "return_rate_bp" && n > 100 ? undefined : n * FIELD_TEXT[c.field].scale;
}
export const conditionInput = (c: TagCondition): string => grouped(c.value / FIELD_TEXT[c.field].scale);

/** Hai điều kiện ngược nhau thì không khách nào vào được: "từ 5 đơn" cùng "tối đa 2 đơn". */
export function conflicting(list: readonly TagCondition[]): boolean {
  return list.some(
    (a) => a.op === "gte" && list.some((b) => b.op === "lte" && b.field === a.field && b.value < a.value),
  );
}

/** Khách chưa mua lần nào thì không có số ngày chưa mua nên không lọt điều kiện đó. */
export function inGroup(s: CustomerStats, list: readonly TagCondition[]): boolean {
  const value: Readonly<Record<GroupField, number | undefined>> = {
    order_count: s.orderCount,
    delivered_count: s.deliveredCount,
    returned_count: s.returnedCount,
    total_spent: s.totalSpent,
    days_since_last_order: s.idleDays,
    return_rate_bp: s.returnRateBp,
  };
  return list.every((c) => {
    const v = value[c.field];
    return v !== undefined && (c.op === "gte" ? v >= c.value : v <= c.value);
  });
}

export const discountText = (d: Discount) => (d.kind === "percent" ? `${String(d.value)}%` : `${grouped(d.value)}đ`);

/** Popup Tặng mã đang gõ. */
export interface GiftDraft {
  kind: Discount["kind"];
  value: string;
  max: string;
  min: string;
  days: string;
}
export interface GiftInput {
  discount: Discount;
  maxDiscount?: number;
  minSubtotal: number;
  days: number;
}
const amount = (s: string) => {
  const d = s.replaceAll(".", "").trim();
  return /^\d{1,9}$/u.test(d) ? Number(d) : undefined;
};
export interface GiftErrors {
  value?: string;
  max?: string;
  min?: string;
  days?: string;
}
export function discountError(kind: Discount["kind"], text: string): string | undefined {
  const n = amount(text) ?? 0;
  if (kind === "percent") return n >= 1 && n <= 50 ? undefined : "Nhập từ 1 đến 50%";
  return n >= 1000 ? undefined : "Nhập từ 1.000đ";
}
export function giftErrors(d: GiftDraft): GiftErrors {
  const e: GiftErrors = {};
  const value = discountError(d.kind, d.value);
  if (value !== undefined) e.value = value;
  if (d.kind === "percent" && (amount(d.max) ?? 0) < 1000) e.max = "Nhập từ 1.000đ";
  const min = d.min.trim() === "" ? 0 : amount(d.min);
  if (min === undefined) e.min = "Nhập số tiền";
  else if (d.kind === "amount" && value === undefined && min < (amount(d.value) ?? 0))
    e.min = "Đơn tối thiểu phải bằng hoặc hơn số tiền giảm";
  const days = amount(d.days) ?? 0;
  if (days < 1 || days > 365) e.days = "Nhập từ 1 đến 365 ngày";
  return e;
}
/** Chỉ gọi khi giftErrors rỗng. */
export function giftInput(d: GiftDraft): GiftInput {
  return {
    discount: { kind: d.kind, value: amount(d.value) ?? 0 },
    ...(d.kind === "percent" ? { maxDiscount: amount(d.max) ?? 0 } : {}),
    minSubtotal: amount(d.min) ?? 0,
    days: amount(d.days) ?? 0,
  };
}
/** Tiền giảm nhiều nhất nếu mọi người đều dùng mã. */
export const giftCost = (g: GiftInput, people: number) =>
  people * (g.discount.kind === "amount" ? g.discount.value : (g.maxDiscount ?? 0));

export type SkipReason = "has_code" | "no_ads" | "do_not_contact" | "no_phone";
export const SKIP_TEXT: Readonly<Record<SkipReason, string>> = {
  has_code: "còn mã đợt trước chưa dùng",
  no_ads: "không nhận quảng cáo",
  do_not_contact: "không muốn liên hệ",
  no_phone: "chưa có SĐT",
};
export interface GiftPreview {
  give: number;
  skipped: { reason: SkipReason; count: number }[];
}

export type WaitStatus = "waiting" | "arrived" | "told" | "bought";
export const WAIT_TEXT: Readonly<Record<WaitStatus, string>> = {
  waiting: "Đang chờ",
  arrived: "Đã về",
  told: "Đã báo",
  bought: "Đã mua",
};
export const WAITS: readonly WaitStatus[] = ["waiting", "arrived", "told", "bought"];
export interface Wait {
  id: string;
  customer: CareCustomer;
  variantId: string;
  item: string;
  sku: string;
  askedAt: string;
  /** Tồn bán được lúc này. */
  available: number;
  status: WaitStatus;
}
/** Hàng về rồi lại hết trước khi kịp báo khách. */
export const soldOutAgain = (w: Pick<Wait, "status" | "available">) => w.status === "arrived" && w.available <= 0;

export interface Share {
  count: number;
  of: number;
}
/** Ít hơn số này thì tỷ lệ chưa nói lên điều gì: chỉ hiện số lượng. */
export const ENOUGH = 20;
/** "84%"; undefined: chưa đủ dữ liệu. */
export const percent = (s: Share) => (s.of < ENOUGH ? undefined : `${String(Math.round((s.count / s.of) * 100))}%`);

export interface CareReport {
  total: number;
  onTime: Share;
  reached: Share;
  unhappy: {
    product: string;
    count: number;
    sizes: { size: string; count: number }[];
    reasons: { name: string; count: number }[];
  }[];
  /** Khách mua lại trong 30 ngày sau khi được chăm sóc; đơn hoàn không tính. */
  rebuy: ({ kind: CareRuleKey } & Share)[];
}
export interface ReportRow {
  id: string;
  customer: CareCustomer;
  kind: CareKind;
  at: string;
  text: string;
}
