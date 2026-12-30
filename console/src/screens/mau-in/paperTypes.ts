// Ô Loại phiếu và Mẫu in (khổ giấy) của màn Mẫu in, tên như Nhanh (docs/luong-nhanh/cai-dat.md).
import {
  BILL_KIND_PRINT,
  ORDER_KINDS,
  RETURN_KIND_PRINT,
  type PrintKey,
  type PrintKind,
  type SavedPrintKey,
} from "../../shared/in/printTemplates";

/** Các loại máy chủ lưu mẫu của shop: sửa được, có lịch sử. */
const SAVED_KEYS: readonly SavedPrintKey[] = ["a4", "a5", "a4x4", "k80", "nhan", "tra"];
/** Khóa của loại máy chủ đang lưu; loại chỉ có mẫu gốc (Hóa đơn bán lẻ, chờ việc A9 của kenh-ban.md) thì undefined. */
export const savedKey = (key: string | null): SavedPrintKey | undefined => SAVED_KEYS.find((k) => k === key);
export const SAVED_KINDS: readonly PrintKind[] = [...ORDER_KINDS, RETURN_KIND_PRINT];
export const ALL_KINDS: readonly PrintKind[] = [...SAVED_KINDS, BILL_KIND_PRINT];
/** Mở màn thì vào khổ A5: khổ shop đang dùng, cũng là khổ chọn sẵn ở hộp In. */
export const FIRST_KEY: PrintKey = "a5";

export const PAPER_TYPES: readonly { key: string; text: string; kinds: readonly PrintKey[] }[] = [
  { key: "gui", text: "Phiếu gửi hàng A4 | A5", kinds: ["a4", "a5"] },
  { key: "k80", text: "Phiếu gửi hàng K80", kinds: ["k80"] },
  { key: "a4x4", text: "4 phiếu gửi 1 trang A4", kinds: ["a4x4"] },
  { key: "tra", text: "Phiếu trả hàng", kinds: ["tra"] },
  { key: "nhan", text: "In nhãn đơn hàng", kinds: ["nhan"] },
  { key: "hoadon", text: "Hóa đơn bán lẻ", kinds: ["hoadon"] },
];

/** Các loại Nhanh có mà CRM chưa làm, gọi theo nhóm như plan việc 5. */
export const LOCKED_TYPES = [
  "Báo giá",
  "Phiếu xuất nhập kho",
  "Phiếu chuyển kho",
  "Phiếu bảo hành",
  "Phiếu thu chi",
  "Phiếu nhặt hàng sàn",
];

/** Tên đủ để phân biệt mọi mẫu trong lịch sử. */
export function kindName(key: PrintKey): string {
  const type = PAPER_TYPES.find((t) => t.kinds.includes(key));
  const paper = ALL_KINDS.find((k) => k.key === key)?.text ?? "";
  return type === undefined
    ? paper
    : type.kinds.length > 1
      ? `Phiếu gửi hàng, ${paper.toLowerCase().replace(/a(\d)/u, "A$1")}`
      : type.text;
}
