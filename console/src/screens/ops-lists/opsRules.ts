// Quy tắc thuần của hai danh sách còn khóa: câu của từng loại "Cần xem", nhãn hàng giữ quá hạn. Cần gọi lại, Chuyển chậm
// đã sang screens/don/callbackRules.ts.
import type { AgedReservation } from "../../api";

const REVIEW_KIND: Readonly<Record<string, string>> = {
  in_doubt_create: "Không rõ đã tạo",
  missing_items: "Kiện hoàn thiếu món",
  partial_reported: "Giao một phần",
  invalid_edge: "Trạng thái hãng không đi tiếp được",
  unmapped_status: "Hãng báo trạng thái lạ",
  cancel_conflict: "Đã yêu cầu hủy nhưng hãng vẫn giao",
  lost_or_damaged: "Hãng báo mất hoặc hỏng hàng",
  not_current_moved: "Vận đơn cũ vẫn có hàng đi",
  tracking_conflict: "Mã vận đơn trùng",
  stock_short: "Thiếu tồn khi xuất",
  manual_cancel: "Hủy tay ở hãng",
  in_doubt_cancel: "Không rõ đã hủy",
  carrier_ticket: "Hãng đang giữ hàng",
  return_request_failed: "Hãng không nhận yêu cầu hoàn",
  return_message: "Nhắn nhóm hãng yêu cầu hoàn",
  delivered_after_return: "Hãng giao dù đã yêu cầu hoàn",
};

/** Tên loại việc "Cần xem"; loại lạ (chuỗi mở) → hiện nguyên mã. */
export const reviewKindLabel = (kind: string) =>
  Object.hasOwn(REVIEW_KIND, kind) ? (REVIEW_KIND[kind] ?? kind) : kind;

/** Loại có hai nút "Đã tạo"/"Chưa tạo" thay cho "Đã xử lý" (resolveShipmentCreate). */
export const isCreateDoubt = (kind: string) => kind === "in_doubt_create";
/** Loại chỉ xử lý được ở đơn (khối Vận chuyển của đơn): màn chỉ có nút mở đơn (orderActionLabel). return_message
 * đóng bằng "Đã nhắn" trên thẻ vận đơn. */
export const openOrderOnly = (kind: string) => kind === "partial_reported" || kind === "return_message";

/** Chữ của nút mở đơn trên dòng Cần xem loại kind. */
export function orderActionLabel(kind: string): string {
  switch (kind) {
    case "partial_reported":
      return "Ghi giao một phần";
    case "return_message":
      return "Mở đơn để nhắn hãng";
    default:
      return "Mở đơn";
  }
}

/** Nhãn đếm theo loại trong các việc đã tải: [{kind, n}] theo thứ tự xuất hiện đầu tiên. */
export function kindCounts(items: readonly { kind: string }[]): { kind: string; n: number }[] {
  const m = new Map<string, number>();
  for (const it of items) m.set(it.kind, (m.get(it.kind) ?? 0) + 1);
  return [...m].map(([kind, n]) => ({ kind, n }));
}

/** "Đang giữ · 23 ngày" / "Đang giao · 184 ngày". */
export function agedState(r: Pick<AgedReservation, "state" | "ageDays">): string {
  return `${r.state === "held" ? "Đang giữ" : "Đang giao"} · ${String(r.ageDays)} ngày`;
}
