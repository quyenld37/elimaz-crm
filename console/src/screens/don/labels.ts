// Chữ tiếng Việt của nhãn đơn, trạng thái, lý do hủy, lý do chờ, phiếu trả (kế hoạch M2 Task M2-28; bảng nhãn ở Task
// M2-08, lý do hủy Q18). 17 nhãn (sending của M3 Task M3-28) đúng thứ tự orderview.Labels()
// (internal/queries/orderview/label.go): nguồn duy nhất của nhãn là máy chủ, màn chỉ đổi khóa sang chữ. Câu lý do từ chối mã: COUPON_REASON_MESSAGES (src/app/errors.ts).
import type {
  CancelReason,
  OrderCounts,
  OrderLabel,
  OrderStatus,
  PendingReason,
  ReturnKind,
  ReturnStatus,
} from "../../api";
import { statusTone, type Tone } from "../../ui";

/** 17 nhãn theo thứ tự thanh nhãn (orderview.Labels()). */
export const LABEL_ORDER: readonly OrderLabel[] = [
  "draft",
  "new",
  "awaiting_discount_approval",
  "awaiting_customer",
  "out_of_stock",
  "confirmed",
  "packing",
  "packed",
  "sending",
  "awaiting_pickup",
  "shipping",
  "delivery_failed",
  "returning",
  "cancel_requested",
  "cancelled",
  "delivered",
  "returned",
];

export const LABEL_TEXT: Readonly<Record<OrderLabel, string>> = {
  draft: "Nháp",
  new: "Mới",
  awaiting_discount_approval: "Chờ duyệt giảm giá",
  awaiting_customer: "Chờ khách xác nhận",
  out_of_stock: "Chờ hàng",
  confirmed: "Đã xác nhận",
  packing: "Đang đóng gói",
  packed: "Đã đóng gói",
  sending: "Đang gửi hãng",
  awaiting_pickup: "Chờ thu gom",
  shipping: "Đang chuyển",
  delivery_failed: "Thất bại",
  returning: "Đang hoàn",
  cancel_requested: "Đang yêu cầu hủy",
  cancelled: "Đã hủy",
  delivered: "Thành công",
  returned: "Đã hoàn",
};

export type OrderGroupKey = "confirm" | "pack" | "ship" | "done" | "returns" | "cancel";

export interface OrderGroup {
  key: OrderGroupKey;
  text: string;
  /** Nhãn con của nhóm theo thứ tự thanh nhãn; chọn nhóm thì lọc đúng các nhãn này. */
  labels: readonly OrderLabel[];
}

/**
 * 6 nhóm của Nhanh trên thanh danh sách (Task 564, HV5 bản đã chốt 29/11): máy chủ vẫn trả 17 nhãn (API đếm của Task
 * 576), màn gộp tại đây. Nhãn Nhanh không có ("Chờ duyệt giảm giá") nằm trong nhóm Xác nhận như chip của đơn Mới.
 */
export const ORDER_GROUPS: readonly OrderGroup[] = [
  {
    key: "confirm",
    text: "Xác nhận",
    labels: ["draft", "new", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"],
  },
  { key: "pack", text: "Đóng gói", labels: ["confirmed", "packing", "packed", "sending"] },
  { key: "ship", text: "Đang chuyển", labels: ["awaiting_pickup", "shipping", "delivery_failed"] },
  { key: "done", text: "Thành công", labels: ["delivered"] },
  { key: "returns", text: "Chuyển hoàn", labels: ["returning", "returned"] },
  { key: "cancel", text: "Hủy", labels: ["cancel_requested", "cancelled"] },
];

export function groupOf(l: OrderLabel): OrderGroupKey {
  const g = ORDER_GROUPS.find((x) => x.labels.includes(l));
  // Bảng phủ đủ 17 nhãn (labels.test.ts); nhãn lạ của máy chủ mới rơi vào nhóm đầu thay vì mất khỏi thanh.
  return g?.key ?? "confirm";
}

// Nhãn cần người xử lý: tô đỏ ở nhóm của nó (không tách nhóm riêng) và vào "Việc cần làm ngay" (HV5, đối chiếu Nhanh).
const ATTENTION: ReadonlySet<OrderLabel> = new Set([
  "awaiting_discount_approval",
  "out_of_stock",
  "delivery_failed",
  "cancel_requested",
]);
export const isAttention = (l: OrderLabel): boolean => ATTENTION.has(l);

type GroupTotals = Record<OrderGroupKey, number>;
const zeroTotals = (): GroupTotals => ({ confirm: 0, pack: 0, ship: 0, done: 0, returns: 0, cancel: 0 });

/** Số đơn mỗi nhóm từ số đếm 17 nhãn của máy chủ. */
export function groupCounts(c: Pick<OrderCounts, "labels">): GroupTotals {
  const t = zeroTotals();
  for (const x of c.labels) t[groupOf(x.label)] += x.count;
  return t;
}

/** Số đơn cần xử lý của mỗi nhóm (để tô đỏ số của nhóm). */
export function attentionByGroup(c: Pick<OrderCounts, "labels">): GroupTotals {
  const t = zeroTotals();
  for (const x of c.labels) if (isAttention(x.label)) t[groupOf(x.label)] += x.count;
  return t;
}

// Hủy hiện theo lý do như Nhanh (Task 564, N1); đơn hủy qua hãng (cancelledViaCarrier, Task 593) hiện "HVC hủy" dù
// lý do nhân viên chọn là gì (máy chủ giữ lý do đó).
const CANCEL_CHIP: Readonly<Record<CancelReason, string>> = {
  customer_changed_mind: "Khách hủy",
  unreachable: "Khách hủy",
  wrong_info: "Khách hủy",
  other: "Khách hủy",
  out_of_stock: "Hết hàng",
  draft_expired: "Hệ thống hủy",
  duplicate: "Hệ thống hủy",
};

export interface RowChip {
  text: string;
  tone: Tone;
}

/**
 * Chip trạng thái của một dòng đơn. Đơn hủy qua hãng hiện "HVC hủy", đơn hủy khác theo lý do; đơn Mới đã có người
 * nhận hiện "Đang xác nhận" (suy ra, không đổi dữ liệu, không thêm trạng thái); còn lại là nhãn của máy chủ.
 */
export function rowChip(o: {
  label: OrderLabel;
  cancelReason?: CancelReason | undefined;
  cancelledViaCarrier?: boolean | undefined;
  careBy?: unknown;
}): RowChip {
  if (o.label === "cancelled" && o.cancelledViaCarrier === true) {
    return { text: "HVC hủy", tone: statusTone("order", "cancelled") };
  }
  if (o.label === "cancelled" && o.cancelReason !== undefined) {
    return { text: CANCEL_CHIP[o.cancelReason], tone: statusTone("order", "cancelled") };
  }
  if (o.label === "new" && o.careBy !== undefined) return { text: "Đang xác nhận", tone: "current" };
  return { text: LABEL_TEXT[o.label], tone: statusTone("order", o.label) };
}

export const STATUS_TEXT: Readonly<Record<OrderStatus, string>> = {
  draft: "Nháp",
  new: "Mới",
  confirmed: "Đã xác nhận",
  cancel_requested: "Đang yêu cầu hủy",
  cancelled: "Đã hủy",
  delivered: "Thành công",
  returned: "Đã hoàn",
};

export const PENDING_REASON_TEXT: Readonly<Record<PendingReason, string>> = {
  awaiting_customer: "Chờ khách xác nhận",
  out_of_stock: "Hết hàng",
  discount_approval: "Chờ duyệt giảm giá",
};

export const CANCEL_REASON_TEXT: Readonly<Record<CancelReason, string>> = {
  customer_changed_mind: "Khách đổi ý",
  out_of_stock: "Hết hàng",
  unreachable: "Không liên lạc được",
  wrong_info: "Sai thông tin",
  other: "Lý do khác",
  draft_expired: "Đơn nháp hết hạn",
  duplicate: "Đơn trùng",
};

/** Lý do nhân viên chọn khi hủy (CancelOrderRequest.reason), thứ tự của mockup. */
export const STAFF_CANCEL_REASONS = [
  "customer_changed_mind",
  "out_of_stock",
  "unreachable",
  "wrong_info",
  "other",
] as const;
export type StaffCancelReason = (typeof STAFF_CANCEL_REASONS)[number];

export const RETURN_KIND_TEXT: Readonly<Record<ReturnKind, string>> = {
  carrier_return: "Hãng hoàn",
  customer_return: "Khách trả",
  exchange: "Đổi",
  partial_delivery: "Giao một phần",
};

export const RETURN_STATUS_TEXT: Readonly<Record<ReturnStatus, string>> = {
  requested: "Chờ nhận hàng",
  received: "Đã nhận",
  restocked: "Đã nhập kho",
  closed: "Đã đóng",
  cancelled: "Đã hủy",
};

// Lý do máy chủ ghi ở lịch sử trạng thái ngoài lý do hủy (internal/modules/order: discountpolicy.go, confirm.go,
// cancel.go, returns.go; đảo Thành công: internal/modules/fulfillment/apply_effects.go).
const SERVER_REASON_TEXT: Readonly<Record<string, string>> = {
  manual_discount_over_threshold: "Giảm tay vượt mức duyệt",
  discount_approved: "Đã duyệt giảm giá",
  carrier_rejected_cancel: "Hãng từ chối hủy",
  carrier_returned: "Hãng hoàn hàng",
  carrier_corrected: "Hãng sửa trạng thái từ Thành công sang Đang hoàn",
  staff_corrected: "Nhân viên đổi Thành công sang Đang hoàn",
};

/** Chữ của lý do ở mục đổi trạng thái; lý do lạ → null (không hiện mã máy). */
export function historyReasonText(reason: string | undefined): string | null {
  if (reason === undefined) return null;
  const all: Readonly<Record<string, string>> = { ...CANCEL_REASON_TEXT, ...SERVER_REASON_TEXT };
  return Object.hasOwn(all, reason) ? (all[reason] ?? null) : null;
}

/** Tên trường đã sửa ở mục edit của lịch sử (EditField* của internal/modules/order/edit.go). */
export const FIELD_TEXT: Readonly<Record<string, string>> = {
  lines: "Sản phẩm",
  orderDiscount: "Giảm cấp đơn",
  couponCode: "Mã giảm giá",
  shippingFee: "Phí ship",
  shipAddress: "Địa chỉ giao",
  carrierNote: "Ghi chú cho hãng",
  careBy: "Người phụ trách",
  trafficSourceId: "Nguồn đơn",
};
