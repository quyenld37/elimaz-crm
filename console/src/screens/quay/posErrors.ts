// Câu tiếng Việt riêng của các lệnh quầy, khi câu chung (app/errors.ts) viết cho đơn giao hàng hay cho website.
import { ApiError, errorMessage } from "../../app/errors";

const TEXT: Readonly<Record<string, string>> = {
  quote_changed: "Giá hoặc mã giảm giá vừa đổi. Xem lại Tổng thanh toán mới rồi bấm Lưu.",
  return_not_allowed: "Hóa đơn này không trả hàng tại quầy được.",
  return_qty_exceeds: "Số trả lớn hơn số còn trả được. Xem lại số còn trả được ở từng món rồi sửa.",
  refund_mismatch: "Tiền trả khách vừa đổi. Xem lại số tiền rồi lưu lại.",
  return_credit_other_shift:
    "Phiếu trả thuộc ca khác, không trừ tiền vào hóa đơn này được. Đóng hóa đơn này và lập hóa đơn thường.",
};

export function posErrorText(e: unknown): string {
  return (e instanceof ApiError ? TEXT[e.code] : undefined) ?? errorMessage(e);
}
