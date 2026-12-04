// Ô lọc "Trạng thái: Đang dùng / Đã xóa · n" (rà UI 04/12: "Đã xóa" thành ô lọc thay cho tab) dùng chung cho danh sách
// có thùng rác (Khách, Sản phẩm).
import type { SelectOption } from "./Fields";

/** Hai lựa chọn của ô Trạng thái; `deletedCount` undefined (chưa tải) thì không hiện số. */
export function deletedStatusOptions(deletedCount: number | undefined): SelectOption[] {
  return [
    { value: "active", label: "Đang dùng" },
    { value: "deleted", label: deletedCount === undefined ? "Đã xóa" : `Đã xóa · ${String(deletedCount)}` },
  ];
}
