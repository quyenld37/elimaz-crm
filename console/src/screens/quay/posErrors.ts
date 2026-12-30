// Câu tiếng Việt cho mã lỗi đề xuất của các lệnh quầy (pendingApi.ts); mã khác dùng câu chung.
import { ApiError, errorMessage } from "../../app/errors";

const TEXT: Readonly<Record<string, string>> = {
  shift_not_open: "Chưa mở ca. Vào màn Bán lẻ bấm Tiền vào ca rồi làm lại.",
  shift_stale: "Ca hôm trước chưa kết. Kết ca cũ ở màn Bán lẻ, mở ca mới rồi làm lại.",
  shift_closed: "Ca này đã kết, không sửa được nữa.",
  shift_changed: "Trong lúc đếm tiền có hóa đơn, phiếu trả hoặc chi phí mới. Số đã cập nhật, xem lại rồi kết ca.",
  note_required: "Tiền lệch so với máy tính: ghi chú lý do rồi mới kết ca.",
  sale_fully_returned: "Hóa đơn này đã trả hết, không lập thêm phiếu trả được.",
  return_exceeds: "Số trả lớn hơn số còn trả được. Đóng phiếu, mở lại hóa đơn rồi nhập lại.",
  fee_exceeds: "Phí trả hàng lớn hơn tiền trả lại.",
  refund_mismatch: "Tiền trả khách vừa đổi. Đóng phiếu, mở lại hóa đơn rồi nhập lại.",
  return_credit_used: "Phiếu trả này đã trừ tiền vào một hóa đơn khác. Đóng hóa đơn này và lập hóa đơn thường.",
  return_credit_exceeds: "Khoản trừ tiền trả hàng lớn hơn tiền trả khách của phiếu.",
};

export function posErrorText(e: unknown): string {
  return (e instanceof ApiError ? TEXT[e.code] : undefined) ?? errorMessage(e);
}
