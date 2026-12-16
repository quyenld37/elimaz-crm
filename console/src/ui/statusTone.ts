// Bảng "trạng thái → tông" dùng chung (Task 562, mockup bộ component mục 3): mọi màn chọn màu nhãn trạng thái từ đây,
// không tự chọn. Sáu tông (ux-0312, apps/crm/DESIGN.md): new (mới, chưa ai xử lý), current (đang chạy bình thường),
// attention (cần chú ý, vàng; chủ shop duyệt 03/12), success (đã xong tốt; "đang hoạt động" bình thường là current), danger (phải xử lý ngay), off (đã tắt, đã hủy,
// đã đóng). Mỗi bảng là Record theo kiểu của máy chủ, nên thêm trạng thái mới ở
// hợp đồng thì tsc báo thiếu dòng ở đây.
import type {
  CarrierAccountStatus,
  ChannelAccountStatus,
  CodMatchStatus,
  CodStatementStatus,
  CouponStatus,
  FlashSaleStatus,
  MessageSendStatus,
  OrderLabel,
  ReturnStatus,
  ShipmentStatus,
  StockDocumentStatus,
  WebCampaignStatus,
} from "../api";

export type Tone = "new" | "current" | "attention" | "success" | "danger" | "off";

const order: Readonly<Record<OrderLabel, Tone>> = {
  draft: "off",
  new: "new",
  awaiting_discount_approval: "danger",
  awaiting_customer: "attention",
  out_of_stock: "danger",
  confirmed: "current",
  packing: "current",
  packed: "current",
  sending: "current",
  awaiting_pickup: "current",
  shipping: "current",
  delivery_failed: "danger",
  returning: "attention",
  cancel_requested: "attention",
  cancelled: "off",
  delivered: "success",
  returned: "off",
};

const shipment: Readonly<Record<ShipmentStatus, Tone>> = {
  creating: "new",
  awaiting_pickup: "current",
  shipping: "current",
  delivery_failed: "danger",
  delivered: "success",
  returning: "attention",
  returned: "off",
  cancel_requested: "attention",
  cancelled: "off",
};

const stockDocument: Readonly<Record<StockDocumentStatus, Tone>> = {
  draft: "new",
  posted: "success",
  cancelled: "off",
};

const coupon: Readonly<Record<CouponStatus, Tone>> = { active: "current", disabled: "off" };

const codStatement: Readonly<Record<CodStatementStatus, Tone>> = {
  imported: "new",
  parsing: "current",
  parse_failed: "danger",
  parsed: "current",
  matched: "current",
  confirmed: "success",
};

const codMatch: Readonly<Record<CodMatchStatus, Tone>> = {
  pending: "new",
  matched: "success",
  amount_mismatch: "danger",
  external: "off",
  duplicate: "danger",
  fee_only: "off",
};

const orderReturn: Readonly<Record<ReturnStatus, Tone>> = {
  requested: "new",
  received: "current",
  restocked: "success",
  closed: "off",
  cancelled: "off",
};

const carrierAccount: Readonly<Record<CarrierAccountStatus, Tone>> = {
  draft: "new",
  checking: "current",
  active: "current",
  auth_failed: "danger",
  paused: "off",
  revoked: "off",
  disabled: "off",
};

const flashSale: Readonly<Record<FlashSaleStatus, Tone>> = {
  draft: "off",
  scheduled: "new",
  open: "current",
  closed: "off",
};

const channelAccount: Readonly<Record<ChannelAccountStatus, Tone>> = {
  active: "current",
  degraded: "attention",
  disconnected: "danger",
};

const messageSend: Readonly<Record<MessageSendStatus, Tone>> = {
  queued: "new",
  sent: "success",
  failed: "danger",
  checking: "current",
  in_doubt: "attention",
  expired: "off",
  discarded: "off",
};

const webCampaign: Readonly<Record<WebCampaignStatus, Tone>> = {
  draft: "off",
  // ux-1612 (chủ shop chốt 16/12, mục 8 "thêm màu cho sinh động"): đang chạy xanh lá, tạm dừng vàng (khách thấy giá gốc).
  paused: "attention",
  scheduled: "new",
  active: "success",
  ended: "off",
};

export const STATUS_TONE = {
  order,
  shipment,
  stockDocument,
  coupon,
  codStatement,
  codMatch,
  orderReturn,
  carrierAccount,
  flashSale,
  channelAccount,
  messageSend,
  webCampaign,
} as const;

export type StatusDomain = keyof typeof STATUS_TONE;

/** Tông của một trạng thái trong một lĩnh vực; kiểu của `status` theo lĩnh vực nên gõ sai là tsc báo. */
export function statusTone<D extends StatusDomain>(domain: D, status: keyof (typeof STATUS_TONE)[D]): Tone {
  const table: Readonly<Record<string, Tone>> = STATUS_TONE[domain];
  return table[String(status)] ?? "off";
}
