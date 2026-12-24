// Lý do hủy đơn theo đúng danh sách và thứ tự của Nhanh (plan 7a). Nhân viên chọn kiểu hủy rồi chọn lý do của kiểu đó.
export type CancelKind = "customer" | "out_of_stock";

export type CancelReasonKey =
  | "wrong_product"
  | "shipping_fee_high"
  | "no_prepay"
  | "duplicate"
  | "unreachable"
  | "customer_changed_mind"
  | "slow_delivery"
  | "bought_in_store"
  | "out_of_stock"
  | "other";

export const REASON_TEXT: Readonly<Record<CancelReasonKey, string>> = {
  wrong_product: "Đặt nhầm sản phẩm",
  shipping_fee_high: "Phí vận chuyển cao",
  no_prepay: "Không muốn chuyển khoản",
  duplicate: "Đơn trùng",
  unreachable: "Không gọi được khách",
  customer_changed_mind: "Khách không mua nữa",
  slow_delivery: "Thời gian giao hàng lâu",
  bought_in_store: "Đã mua tại quầy",
  out_of_stock: "Hết hàng",
  other: "Lý do khác",
};

export const KIND_TEXT: Readonly<Record<CancelKind, string>> = { customer: "Khách hủy", out_of_stock: "Hết hàng" };

export const STAFF_REASONS: Readonly<Record<CancelKind, readonly CancelReasonKey[]>> = {
  customer: [
    "wrong_product",
    "shipping_fee_high",
    "no_prepay",
    "duplicate",
    "unreachable",
    "customer_changed_mind",
    "slow_delivery",
    "bought_in_store",
    "other",
  ],
  out_of_stock: ["out_of_stock", "other"],
};
