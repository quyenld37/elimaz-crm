// Tệp riêng, không nhập gì: qa/fakeBaoCao.ts (chạy lúc nạp cấu hình Vite) cũng dùng.

/** 17 cột của chế độ chi tiết, đúng thứ tự của Nhanh (bỏ "Đang xác nhận"). */
export const STATUS_COLS = [
  "new",
  "awaiting",
  "confirmed",
  "out_of_stock",
  "transfer",
  "packing",
  "packed",
  "awaiting_pickup",
  "shipping",
  "delivered",
  "failed",
  "cancel_customer",
  "cancel_system",
  "cancel_carrier",
  "returning",
  "return_confirm",
  "returned",
] as const;
export type StatusCol = (typeof STATUS_COLS)[number];
