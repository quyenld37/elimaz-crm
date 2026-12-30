// Mẫu in shop tự sửa: màn Mẫu in ghi, hộp In của Đơn hàng đọc (docs/plan/cai-dat.md, việc 5).
import { useQuery } from "@tanstack/react-query";
import { getPrintTemplates, type PrintKeyword, type PrintTemplate } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { PrintKind } from "./printTemplates";

/** Chữ {{ten}}; hình {{{ten}}}; phần lặp {{#ten}}…{{/ten}}. `list`: chỉ dùng được bên trong phần lặp này. */
export type Keyword = PrintKeyword;
export type { PrintTemplate };

export const templatesKey = queryKey("settings.print-templates");

/** Chỉ cần đăng nhập: ai in phiếu cũng đọc được. */
export const usePrintTemplates = () =>
  useQuery({
    queryKey: templatesKey,
    queryFn: () => unwrap(getPrintTemplates()),
    select: (r) => r.items,
  });

/** Loại phiếu với mẫu và số bản của shop. `templates` là null: người in chọn dùng mẫu gốc. */
export function withShopTemplate(kind: PrintKind, templates: readonly PrintTemplate[] | null): PrintKind {
  const t = templates?.find((x) => x.kind === kind.key);
  return t === undefined ? kind : { ...kind, body: t.body ?? kind.body, copies: t.copies };
}

/** Một từ khóa chữ; `list`: chỉ dùng được trong phần lặp đó. */
function word(group: string, key: string, label: string, list = ""): Keyword {
  const k: Keyword = { key, label, group, type: "text" };
  return list === "" ? k : { ...k, list };
}

/**
 * Từ khóa của mẫu Hóa đơn bán lẻ. Các loại khác máy chủ gửi kèm mẫu (print_keywords.json); loại này hợp đồng API chưa
 * có nên tạm khai ở đây, nối máy chủ thì chuyển sang đó (docs/plan/kenh-ban.md, việc A9).
 */
export const BILL_KEYWORDS: readonly Keyword[] = [
  word("Cửa hàng", "tenShop", "Tên shop"),
  word("Cửa hàng", "sdtShop", "SĐT shop"),
  word("Cửa hàng", "diaChiShop", "Địa chỉ shop"),
  word("Hóa đơn", "maHoaDon", "Mã hóa đơn"),
  word("Hóa đơn", "ngayGio", "Ngày giờ bán"),
  word("Hóa đơn", "nguoiBan", "Người bán"),
  word("Hóa đơn", "ghiChu", "Ghi chú"),
  word("Khách hàng", "tenKhach", "Tên khách"),
  { key: "sanPham", label: "Danh sách sản phẩm (lặp từng dòng)", group: "Sản phẩm", type: "list" },
  word("Sản phẩm", "stt", "Số thứ tự dòng", "sanPham"),
  word("Sản phẩm", "ma", "Mã sản phẩm", "sanPham"),
  word("Sản phẩm", "ten", "Tên sản phẩm", "sanPham"),
  word("Sản phẩm", "phanLoai", "Màu, size", "sanPham"),
  word("Sản phẩm", "sl", "Số lượng", "sanPham"),
  word("Sản phẩm", "gia", "Giá bán", "sanPham"),
  word("Sản phẩm", "giam", "Chiết khấu của dòng", "sanPham"),
  word("Sản phẩm", "tien", "Thành tiền", "sanPham"),
  word("Tiền", "tongSL", "Tổng số lượng sản phẩm"),
  word("Tiền", "tongTien", "Tổng tiền"),
  word("Tiền", "chietKhau", "Chiết khấu hóa đơn"),
  word("Tiền", "maGiam", "Mã giảm giá"),
  word("Tiền", "giamMa", "Tiền giảm theo mã"),
  word("Tiền", "tong", "Tổng thanh toán"),
  { key: "thanhToan", label: "Các khoản đã thu (lặp từng dòng)", group: "Tiền", type: "list" },
  word("Tiền", "cach", "Hình thức thanh toán", "thanhToan"),
  word("Tiền", "soTien", "Số tiền đã thu", "thanhToan"),
  word("Tiền", "khachDua", "Tiền mặt khách đưa"),
  word("Tiền", "tienThua", "Tiền thừa trả khách"),
];
