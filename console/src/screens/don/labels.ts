// Chữ tiếng Việt của nhãn đơn, trạng thái, lý do hủy, lý do chờ, phiếu trả (kế hoạch M2 Task M2-28; bảng nhãn ở Task
// M2-08, lý do hủy Q18). 17 nhãn (sending của M3 Task M3-28) đúng thứ tự orderview.Labels()
// (internal/queries/orderview/label.go): nguồn duy nhất của nhãn là máy chủ, màn chỉ đổi khóa sang chữ. Câu lý do từ chối mã: COUPON_REASON_MESSAGES (src/app/errors.ts).
import type {
  CancelReason,
  OrderCancelKind,
  OrderCounts,
  OrderGroup,
  OrderLabel,
  OrderPackStep,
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

/** 6 nhóm của Nhanh theo thứ tự thanh (Task 635: máy chủ trả số, nhãn con, số cần xử lý của từng nhóm; màn chỉ giữ tên). */
export type OrderGroupKey = OrderGroup;
export const GROUP_TEXT: Readonly<Record<OrderGroupKey, string>> = {
  confirm: "Xác nhận",
  pack: "Đóng gói",
  ship: "Đang chuyển",
  done: "Thành công",
  returns: "Chuyển hoàn",
  cancel: "Hủy",
};
/** Ba ô con của tab Đóng gói theo thứ tự làm (orderview.PackSteps, Task 693). */
export const PACK_STEP_TEXT: Readonly<Record<OrderPackStep, string>> = {
  to_send: "Chưa gửi hãng",
  to_pack: "Chờ đóng gói",
  to_pickup: "Chờ SPX lấy",
};
export const PACK_STEPS: readonly OrderPackStep[] = ["to_send", "to_pack", "to_pickup"];

export const GROUP_KEYS: readonly OrderGroupKey[] = ["confirm", "pack", "ship", "done", "returns", "cancel"];

type CountGroup = OrderCounts["groups"][number];

/** Nhóm mở đầu của danh sách đơn theo ?nhom= (Task 700): một trong GROUP_KEYS hay "all"; khác thì "confirm". */
export function groupParam(v: string | null): OrderGroupKey | "all" {
  if (v === "all") return "all";
  return GROUP_KEYS.find((k) => k === v) ?? "confirm";
}

/** Một nhóm trong câu trả lời đếm của máy chủ; chưa có số đếm hoặc nhóm lạ → undefined. */
export const findGroup = (c: Pick<OrderCounts, "groups"> | undefined, k: OrderGroupKey): CountGroup | undefined =>
  c?.groups.find((g) => g.group === k);

// Nhãn cần người xử lý (tô đỏ số ở nhãn con). Máy chủ chỉ trả tổng cần xử lý của cả nhóm (groups[].attention), chưa trả
// theo từng nhãn nên bảng nhỏ này còn ở màn (xem "Việc phát hiện thêm" của Task 648).
const ATTENTION: ReadonlySet<OrderLabel> = new Set([
  "awaiting_discount_approval",
  "out_of_stock",
  "delivery_failed",
  "cancel_requested",
]);
export const isAttention = (l: OrderLabel): boolean => ATTENTION.has(l);

/** Loại hủy theo Nhanh (máy chủ: orderview.CancelKind, Task 635). */
export const CANCEL_KIND_TEXT: Readonly<Record<OrderCancelKind, string>> = {
  customer: "Khách hủy",
  out_of_stock: "Hết hàng",
  system: "Hệ thống hủy",
  carrier: "HVC hủy",
};

// Chi tiết đơn (getOrder) chưa trả cancelKind nên suy từ lý do + cờ hãng như máy chủ (QĐ-635-2); danh sách dùng
// cancelKind của máy chủ, không suy.
function deriveCancelKind(reason: CancelReason | undefined, viaCarrier: boolean | undefined): OrderCancelKind {
  if (viaCarrier === true) return "carrier";
  if (reason === "out_of_stock") return "out_of_stock";
  if (reason === "draft_expired" || reason === "duplicate") return "system";
  return "customer";
}

export interface RowChip {
  text: string;
  tone: Tone;
}

/**
 * Chip trạng thái của một dòng đơn. Đơn hủy hiện theo loại hủy (Khách hủy, Hết hàng, Hệ thống hủy, HVC hủy); đơn Mới
 * đã có người nhận hiện "Đang xác nhận" (suy ra, không đổi dữ liệu, không thêm trạng thái); còn lại là nhãn của máy chủ.
 */
export function rowChip(o: {
  label: OrderLabel;
  cancelKind?: OrderCancelKind | undefined;
  cancelReason?: CancelReason | undefined;
  cancelledViaCarrier?: boolean | undefined;
  careBy?: unknown;
  resendNeeded?: boolean | undefined;
  packingStatus?: string | undefined;
  /** Vận đơn hiện hành đã in nhãn chưa; bỏ trống khi không biết (chi tiết đơn). */
  labelPrinted?: boolean | undefined;
  /** Vận đơn hiện hành đang chờ hãng xác nhận hủy. */
  cancelPending?: boolean | undefined;
}): RowChip {
  if (o.label === "cancelled") {
    const kind = o.cancelKind ?? deriveCancelKind(o.cancelReason, o.cancelledViaCarrier);
    return { text: CANCEL_KIND_TEXT[kind], tone: statusTone("order", "cancelled") };
  }
  if (o.label === "new" && o.careBy !== undefined) return { text: "Đang xác nhận", tone: "current" };
  // Task 693: ở tab Đóng gói chip nói việc còn phải làm (suy ra, không thêm trạng thái).
  if (o.resendNeeded === true) return { text: "Cần gửi lại", tone: "attention" };
  if (o.cancelPending === true && o.label !== "cancel_requested") return { text: "Chờ hãng hủy", tone: "attention" };
  if (o.label === "awaiting_pickup") {
    if (o.packingStatus === "packed") return { text: "Đã đóng gói", tone: statusTone("order", "packed") };
    if (o.labelPrinted === false) return { text: "Chưa in nhãn", tone: "attention" };
    return { text: o.labelPrinted === true ? "Đã in nhãn" : "Chờ đóng gói", tone: statusTone("order", o.label) };
  }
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
  orderDiscount: "Giảm giá đơn",
  couponCode: "Mã giảm giá",
  shippingFee: "Phí ship",
  shipAddress: "Địa chỉ giao",
  carrierNote: "Ghi chú cho hãng",
  careBy: "Người phụ trách",
  trafficSourceId: "Nguồn đơn",
};
