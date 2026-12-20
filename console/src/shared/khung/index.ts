// Khung dùng chung của giao diện mới (Task 716, bước 2 lô 1 của docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md). Màn
// chuyển ở bước 4 chỉ ghép từ đây và component shadcn; bộ cũ (src/ui) xóa ở bước 5. Theme: ./theme.css.
/** Vỏ app: thanh biểu tượng navy, thanh trên, thanh menu dưới trên điện thoại. */
export { AppShell } from "./app-shell";
export type { AppShellProps, NavItem } from "./app-shell";
/** Ô chữ chống dữ liệu khó: một dòng "…", tối đa 2 dòng, chữ dài, tiền, số, mã, SĐT che, ảnh thu nhỏ, nhãn +N. */
export {
  Clamp,
  Code,
  FirstAndMore,
  LongText,
  Money,
  MoreTag,
  Num,
  OneLine,
  Phone,
  TagLine,
  Thumb,
  TwoRow,
} from "./cells";
/** Bảng danh sách cấp màn: Table shadcn, chọn nhiều, đủ trạng thái, thẻ trên điện thoại, phân trang luôn hiện. */
export { DataTable } from "./data-table";
export type { Column, DataTableProps, Selection, TableState } from "./data-table";
/** Định dạng: tiền đồng, số đếm, ngày giờ múi Việt Nam, SĐT che giữa. */
export { foldVN, formatCount, formatDate, formatDateTime, formatMoney, maskPhone } from "./format";
/** Form dài trong khung phải: thanh Lưu dính đầu (Ctrl/⌘ S), khối "Chưa lưu được: N lỗi cần sửa". */
export { ErrorSummary, FormBar } from "./form";
export type { FormBarProps, FormError } from "./form";
/** Hộp thoại: form ngắn trong hộp, hỏi lại cạnh nút, hỏi lại giữa màn (lý do, gõ xác nhận), xem trước sửa nhiều, kết quả. */
export { BulkPreview, BulkResult, ConfirmDialog, ConfirmPopover, FormDialog } from "./dialogs";
export type {
  BulkChange,
  BulkItem,
  BulkPreviewProps,
  BulkResultProps,
  BulkSkip,
  ConfirmDialogProps,
  ConfirmPopoverProps,
  FormDialogProps,
} from "./dialogs";
/** Khung danh sách – chi tiết trong một trang: ?mo=, ↑ ↓, Esc, hỏi Lưu · Bỏ · Ở lại, điện thoại phủ kín màn. */
export { ActiveRow, BulkBar, ListDetail, NEW_ID, OpenRow, RowOpen, useIsNarrow, useOpenParam } from "./list-detail";
export type { ListDetailProps } from "./list-detail";
/** Đầu màn, hàng bộ lọc tự xuống hàng, khối có tiêu đề trong chi tiết. */
export { FilterBar, PageHeader, Section } from "./page-header";
/** Trang cài đặt: mục lục bên, các dòng cài đặt có tên, mô tả và ô sửa. */
export { SettingRow, SettingsPage } from "./settings";
/** Thanh phân trang chung: 25/50/100 dòng (mặc định 50), nhớ theo màn. */
export { DEFAULT_PAGE_SIZE, PAGE_SIZES, Pager, rangeText, useCursorPages, useDevicePref, usePageSize } from "./pager";
export type { PageSize, PagerProps } from "./pager";
/** Khối trống, lỗi (Thử lại, mã yêu cầu), không quyền, đang tải, đang lưu. */
export { EmptyBlock, ErrorBlock, ErrorLine, ForbiddenBlock, LoadingLines, Saving } from "./states";
/** Nhãn trạng thái: Badge shadcn, 8 sắc Radix, bảng trạng thái → sắc của đơn và vận đơn. */
export { HUES, ORDER_HUE, SHIPMENT_HUE, StatusBadge } from "./status";
export type { Hue } from "./status";
/** Ô tìm rồi chọn (Combobox shadcn): hỏi máy chủ sau khi ngừng gõ, có dòng thêm nhanh. */
export { SEARCH_DELAY_MS, SearchPick, useDebounced } from "./search-pick";
export type { SearchPickProps } from "./search-pick";
