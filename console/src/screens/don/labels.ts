// Chữ tiếng Việt của nhãn đơn, trạng thái, lý do hủy, lý do chờ, phiếu trả (kế hoạch M2 Task M2-28; bảng nhãn ở Task
// M2-08, lý do hủy Q18). 17 nhãn (sending của M3 Task M3-28) đúng thứ tự orderview.Labels()
// (internal/queries/orderview/label.go): nguồn duy nhất của nhãn là máy chủ, màn chỉ đổi khóa sang chữ. Câu lý do từ chối mã: COUPON_REASON_MESSAGES (src/app/errors.ts).
import type {
  CancelReason,
  OrderCancelKind,
  OrderLabel,
  OrderStatus,
  PendingReason,
  ReturnKind,
  ReturnStatus,
} from "../../api";
import { REASON_TEXT } from "./cancelReasons";
import { cancelKindOf } from "./orderMenu";

/** 18 nhãn theo thứ tự thanh nhãn (orderview.Labels()). */
export const LABEL_ORDER: readonly OrderLabel[] = [
  "draft",
  "new",
  "awaiting_payment",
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
  // Nháp, chờ chuyển khoản, chờ duyệt giảm giá: Nhanh không có, hiện là Mới (chủ shop 23/12 bỏ duyệt giảm giá).
  draft: "Mới",
  new: "Mới",
  awaiting_payment: "Mới",
  awaiting_discount_approval: "Mới",
  awaiting_customer: "Chờ xác nhận",
  out_of_stock: "Hết hàng",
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

/** Loại hủy theo Nhanh. */
export const CANCEL_KIND_TEXT: Readonly<Record<OrderCancelKind, string>> = {
  customer: "Khách hủy",
  out_of_stock: "Hết hàng",
  system: "Hệ thống hủy",
  carrier: "HVC hủy",
};

/**
 * Nhãn trước khi gửi hãng hoặc trước khi báo hãng hủy. Hợp đồng chỉ có ở dòng danh sách, đơn đầy đủ (Order) chưa có
 * nên đọc an toàn.
 */
export function labelBeforeOf(o: object): OrderLabel | undefined {
  const v: unknown = "labelBefore" in o ? o.labelBefore : undefined;
  return LABEL_ORDER.find((l) => l === v);
}

/**
 * Nhãn để hiện: tên trạng thái chỉ dùng tên của Nhanh (plan, Bảng trạng thái, bản 24/12). Nháp, chờ chuyển khoản và chờ
 * duyệt giảm giá hiện là Mới; đơn đang gửi hãng hoặc đã báo hãng hủy giữ nhãn trước đó, kèm một dòng chữ nhỏ (chipNote).
 */
export function shownLabel(o: { label: OrderLabel; labelBefore?: OrderLabel | undefined }): OrderLabel {
  if (["draft", "awaiting_payment", "awaiting_discount_approval"].includes(o.label)) return "new";
  if (o.label === "sending") return o.labelBefore ?? labelBeforeOf(o) ?? "confirmed";
  if (o.label === "cancel_requested") return o.labelBefore ?? labelBeforeOf(o) ?? "shipping";
  return o.label;
}

/** Chữ trên nhãn trạng thái của một đơn (plan, Bảng trạng thái); màu theo ORDER_HUE của khung. */
export function chipText(o: {
  label: OrderLabel;
  labelBefore?: OrderLabel | undefined;
  cancelKind?: OrderCancelKind | undefined;
  cancelReason?: CancelReason | undefined;
  cancelledViaCarrier?: boolean | undefined;
  /** Hãng đã trả hàng về shop, kho chưa nhận. */
  backAtShop?: boolean;
}): string {
  if (o.label === "cancelled") return CANCEL_KIND_TEXT[cancelKindOf(o)];
  if (o.label === "returning" && o.backAtShop === true) return "Xác nhận hoàn";
  return LABEL_TEXT[shownLabel(o)];
}

/** Dòng chữ nhỏ dưới nhãn: đơn đang chờ hãng trả lời, có sự cố giao hàng cần xử lý, hay tiền chuyển khoản. */
export function chipNote(o: {
  label: OrderLabel;
  createState?: string | undefined;
  /** Vận đơn có việc ở tab Sự cố giao hàng. */
  needsReview?: boolean | undefined;
  /** Dòng của lượt thanh toán: đang chờ chuyển khoản, đã chuyển khoản. */
  payNote?: string | null | undefined;
}): string | null {
  if (o.label === "sending") {
    if (o.createState === "unknown") return "Chưa rõ hãng đã nhận";
    // Đã thôi gửi, chờ nhân viên bấm "Gửi lại hãng".
    if (o.createState === "not_sent") return "Chưa gửi được hãng";
    return "Đang gửi hãng";
  }
  if (o.label === "cancel_requested") return "Đã báo hãng hủy";
  if (o.needsReview === true) return "Sự cố giao hàng";
  return o.payNote ?? null;
}

export const STATUS_TEXT: Readonly<Record<OrderStatus, string>> = {
  draft: "Mới",
  new: "Mới",
  confirmed: "Đã xác nhận",
  cancel_requested: "Đang yêu cầu hủy",
  cancelled: "Đã hủy",
  delivered: "Thành công",
  returned: "Đã hoàn",
};

export const PENDING_REASON_TEXT: Readonly<Record<PendingReason, string>> = {
  awaiting_customer: "Chờ xác nhận",
  out_of_stock: "Hết hàng",
  awaiting_payment: "Chờ chuyển khoản",
  // Chỉ còn ở lịch trình của đơn cũ.
  discount_approval: "Chờ duyệt giảm giá",
};

/** Lý do hủy sắp có trong hợp đồng API (PR máy chủ "Kiểu hủy và lý do hủy của Nhanh"); khai sẵn để bảng đủ chữ ở cả hai bản. */
type NewCancelReason =
  | "wrong_product"
  | "shipping_fee_high"
  | "no_prepay"
  | "slow_delivery"
  | "bought_in_store"
  | "deleted"
  | "payment_timeout";

export const CANCEL_REASON_TEXT: Readonly<Record<CancelReason | NewCancelReason, string>> = {
  wrong_product: REASON_TEXT.wrong_product,
  shipping_fee_high: REASON_TEXT.shipping_fee_high,
  no_prepay: REASON_TEXT.no_prepay,
  slow_delivery: REASON_TEXT.slow_delivery,
  bought_in_store: REASON_TEXT.bought_in_store,
  deleted: "Đơn bị xóa",
  customer_changed_mind: "Khách đổi ý",
  out_of_stock: "Hết hàng",
  unreachable: "Không liên lạc được",
  wrong_info: "Sai thông tin",
  other: "Lý do khác",
  draft_expired: "Đơn nháp hết hạn",
  duplicate: "Đơn trùng",
  payment_timeout: "Quá hạn thanh toán",
};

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
  reopened: "Mở lại đơn đã hủy",
  carrier_rejected_cancel: "Hãng từ chối hủy",
  carrier_returned: "Hãng hoàn hàng",
  carrier_corrected: "Hãng sửa trạng thái từ Thành công sang Đang hoàn",
  staff_corrected: "Nhân viên đổi Thành công sang Đang hoàn",
};

/** Chữ của lý do ở mục đổi trạng thái; lý do lạ → null (không hiện mã máy). */
export function historyReasonText(reason: string | undefined): string | null {
  if (reason === undefined) return null;
  const all: Readonly<Record<string, string>> = { ...CANCEL_REASON_TEXT, ...REASON_TEXT, ...SERVER_REASON_TEXT };
  return Object.hasOwn(all, reason) ? (all[reason] ?? null) : null;
}

/** Tên trường đã sửa ở mục edit của lịch sử (EditField* của internal/modules/order/edit.go). */
export const FIELD_TEXT: Readonly<Record<string, string>> = {
  lines: "Sản phẩm",
  unitPrice: "Giá bán",
  orderDiscount: "Giảm giá đơn",
  couponCode: "Mã giảm giá",
  shippingFee: "Phí ship",
  shipAddress: "Địa chỉ giao",
  carrierNote: "Ghi chú cho hãng",
  careBy: "Nhân viên bán hàng",
  trafficSourceId: "Nguồn đơn hàng",
};
