// Khung dùng chung của giao diện (luật: DESIGN.md ở gốc apps/crm). Màn chỉ ghép từ đây và component shadcn.
/** Đầu màn, thẻ khối, tiền, ảnh món, khối trống / lỗi / đang tải. */
export {
  CodeLink,
  EmptyBlock,
  ErrorBlock,
  Fact,
  ListPending,
  LoadingLines,
  Money,
  PageHeader,
  RowsLoading,
  Section,
  SmallFact,
  TableLoading,
  Thumb,
} from "./blocks";
/** Số, tiền, ngày giờ thành chữ; SĐT che giữa. */
export {
  cleanPhone,
  displayPhone,
  formatCount,
  formatDate,
  formatDateTime,
  formatMoney,
  maskPhone,
  moneyInput,
  parseMoney,
} from "./format";
/** Nhãn trạng thái và bảng sắc theo trạng thái của máy chủ. */
export {
  CAMPAIGN_HUE,
  CODE_HUE,
  FLASH_HUE,
  GIFT_HUE,
  ORDER_HUE,
  PROGRAM_HUE,
  RETURN_HUE,
  SHIPMENT_HUE,
  StatusBadge,
} from "./status";
export type { Hue } from "./status";
/** Nhãn hội thoại theo màu đặt ở Cài đặt. */
export { TAG_COLORS, TagChip } from "./TagChip";
/** Chọn cột, ghim cột cho bảng: màn khai ColumnSpec, gọi useColumns, đặt nút ColumnMenu. */
export { ColumnMenu } from "./ColumnMenu";
export type { LaterColumn } from "./ColumnMenu";
export type { ColumnSpec } from "./columnRules";
export { useColumns } from "./useColumns";
export { ColumnHead, ColumnRows, ColumnTable, PickAll, columnHeads } from "./ColumnHead";
/** Dòng bấm cả dòng là mở: OpenTable cho máy tính, OpenItem là thẻ trên điện thoại. */
export { OpenItem, OpenTable } from "./OpenRow";
export type { Columns } from "./useColumns";
/** Popup: đầu có biểu tượng, thân cuộn, chân nút. Không tự ghép Dialog ở màn. */
export { Popup, PopupBody, PopupError, PopupFooter, PopupReload } from "./Popup";
export type { PopupTone } from "./Popup";
export { keepOnToast } from "./keepOnToast";
/** Nút tải tệp máy chủ xuất, dùng chung cho mọi danh sách có Xuất dữ liệu. */
export { ExportButton } from "./ExportButton";
/** Màn danh sách: hàng tab có số đếm, thân cuộn (tải, lỗi, rỗng, các dòng), bảng nhiều cột có menu trong dòng. */
export { ListBody, ListTabs, menuTable } from "./ListParts";
/** Bản đang sửa của form: không đổi lúc đang gõ, bấm tải bản mới mới đổi. */
export { useEditBase } from "./useEditBase";
/** Khung to xem, sửa một thứ (máy tính phủ màn, điện thoại ngăn kéo); hỏi lại khi còn chữ chưa lưu. */
export { FullDialog, useLeaveGuard } from "./FullDialog";
/** Hàng đầu của khung to có nút Đóng; DialogPending: thân khung khi không tìm thấy, lỗi, đang tải. */
export { DialogBar, DialogPending } from "./DialogBar";
/** Hàng tab dài hơn màn điện thoại: cuộn tới tab đang đứng. */
export { useTabInView } from "./useTabInView";
/** Back, menu, tải lại khi còn chữ chưa lưu: form gọi useLeaveBlock, vỏ app gọi useRouterLeaveBlock đúng một lần. */
export { allowBack, forgetLeave, holdUnload, letUnload, useLeaveBlock, useRouterLeaveBlock } from "./useLeaveBlock";
/** Khung chi tiết, form nằm trên đường link của danh sách: Back và nút Đóng đều về danh sách. */
export { hasStepBack, useDialogLink, usePeekLink } from "./useDialogLink";
/** Khung to có form: hàng tên và nút Đóng; form báo còn chữ chưa lưu, đang ghi bằng useReport. */
export { FormDialog, useReport } from "./FormDialog";
export type { FormReport } from "./FormDialog";
/** Ô có nhãn kèm lỗi, gợi ý; chân form có Hủy, Lưu. */
export { FormFooter, Labeled, MomentField } from "./FormParts";
/** Ô nhập chưa làm: hiện đúng chỗ, có ổ khóa. */
export { LockedField } from "./LockedField";
/** Mục chưa làm: vẫn hiện, có ổ khóa, không bấm được. LockedItem trong menu, LockedItems dãy nút, LockedTabs hàng tab, LockedMenu một nút mở ra danh sách. CreateMenu: nút Thêm mới có mục khóa. */
export {
  CreateMenu,
  LockedBlock,
  LockedItem,
  LockedItems,
  LockedMenu,
  LockedSection,
  LockedTabs,
  RowMenuTrigger,
  TEXT_LATER,
} from "./Locked";
/** Chân danh sách: Trước / Sau, 20-50-100 dòng. pageNav nối với phân trang theo con trỏ của máy chủ; ListPager ghép sẵn cho useQuery và useCursors. */
export { ListPager, Pager, SIZES, pageNav, pageRange, sizeParam } from "./Pager";
/** Danh sách nhớ ô tìm, chỗ đang cuộn khi sang màn khác rồi quay lại. Trang đang xem: useCursors, usePickedCursors tự nhớ. */
export { keptState, useKeptScroll } from "./kept";
/** Tham số trên đường link của danh sách; con trỏ trang theo bộ lọc. */
export { patchParams, useCursors, useLinkParams, usePickedCursors } from "./listState";
/** Ô gõ có gợi ý (tìm khách, tìm sản phẩm); useDebounced chờ ngừng gõ 250ms. */
export { Suggest, useDebounced } from "./Suggest";
/** Ô tìm một sản phẩm (màu, size) theo mã hoặc tên. */
export { VariantSearch } from "./VariantSearch";
/** Ô chọn có nhãn; ô nhập tiền; INPUT là chiều cao chung của ô nhập. */
export { PickField } from "./PickField";
export { INPUT, MoneyInput } from "./MoneyInput";
/** Ô chọn ngày; ô chọn ngày và giờ (lịch shadcn). Không dùng ô ngày của trình duyệt, lint chặn. */
export { DateField, dayText, toKey } from "./DateField";
export { DateTimeField, TimeSelects } from "./DateTimeField";
/** Ô chọn khoảng ngày của báo cáo và luật chọn kỳ (tối đa 366 ngày, giờ Việt Nam). */
export { PeriodPicker } from "./PeriodPicker";
export { addDays, parsePeriod, periodError, presetPeriod, vnToday, writePeriod } from "./period";
export type { Period } from "./period";
/** Ô chữ có nhãn, câu chỉ dẫn (help) và lỗi dưới ô. */
export { TextField } from "./TextField";
/** Ô chọn ngân hàng nhận tiền theo danh sách VietQR (hồ sơ CTV, tài khoản nhận hoàn của khách). */
export { BankField } from "./BankField";
/** Hộp xem số đầy đủ có nhật ký: số hiện 60 giây rồi tự đóng, có thể kèm nút sao chép. */
export { RevealPopup } from "./RevealPopup";
/** Quyền của người xem: can("order.create"). */
export { PERM, allowed, isOwner, usePerms, visibleItems } from "./perms";
export type { Need } from "./perms";
/** Trang cho đường dẫn không có quyền; DeadEnd: trang cụt có link về trang đầu. */
export { DeadEnd, NoAccess, TEXT_NO_ACCESS } from "./NoAccess";
/** Ô chọn ngày bằng lịch, giá trị 2026-12-25 theo giờ Việt Nam. */
/** Kỳ lọc của danh sách (hôm nay, 7 ngày…) và giờ trên dòng, theo giờ Việt Nam. */
export { DAY_MS, RANGES, RANGE_TEXT, listTime, rangeQuery, vnMidnight, vnMoment, vnSpan } from "./range";
export type { Range } from "./range";
/** Địa chỉ ảnh nhỏ của sản phẩm, đưa vào Thumb. */
export { thumbSrc } from "./thumb";
/** Báo đỏ khi một việc không thành; isConflict: người khác vừa sửa. */
export { TEXT_CONFLICT_NOT_LOADED, failToast, isConflict } from "./failToast";
/** Ô lọc (có mục khóa) và ô tìm của thanh bộ lọc. */
export { AllSelect, FilterSelect, MoreFilters, RangeOptions, SearchBox } from "./filters";
/** Bề rộng màn của bảng danh sách: narrow < 1440px, tight < 1100px. */
export { useTableFit } from "./useTableFit";
export type { Choice } from "./filters";
/** Nhãn trạng thái đơn và chi tiết đơn của màn Đơn hàng, cho màn khác hiện lại tại chỗ. */
export { orderSlots, provideOrderSlots } from "./orderSlots";
export type { OrderAddress, OrderBox, OrderFormProps, OrderInitial, OrderSlots } from "./orderSlots";
/** Ô tích thuần cho bảng hàng nghìn ô (Checkbox của shadcn nặng hơn nhiều). */
export { TickBox } from "./TickBox";
