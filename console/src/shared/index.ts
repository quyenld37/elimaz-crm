// Mã dùng chung của màn hình (luật console 6). tools/catalog đọc các export ở đây vào docs/danh-muc-dung-chung.md;
// ghi chú "khi nào không dùng" ở docs/danh-muc-ghi-chu.yaml (khóa console/src/shared).

/** Hàm đăng ký cho useSyncExternalStore theo mốc màn hình (matchMedia); khung và màn cũ cùng dùng. */
export { subscribeMedia } from "./media";
/** Lớp realtime: báo hiệu "đối tượng vừa đổi" qua SSE, tự canh im lặng, nối lại, nhận ra phiên hết hạn. */
export { createRealtimeClient } from "../realtime/client";
export type { ChangedEvent, RealtimeClient, RealtimeOptions, RealtimeState } from "../realtime/client";
/** Canh API bằng /health/live; báo khi đổi giữa sống và tạm ngừng. */
export { watchApiLive } from "../shell/apiHealth";
export type { ApiLiveOptions } from "../shell/apiHealth";
/** Băng báo của khung theo câu chữ spec 04 mục 6. */
export { Banner, TEXT_API_DOWN, TEXT_RECONNECTING, TEXT_SESSION_EXPIRED } from "../shell/Banner";
export type { BannerProps } from "../shell/Banner";
/** Trạng thái lớp realtime của tab (Hộp chat không báo lỗi riêng khi băng chung đã báo mất kết nối). */
export { RealtimeStateContext, useRealtimeState } from "../shell/realtimeState";
/** Gửi yêu cầu ghi với khóa chống trùng; tự gửi lại cùng khóa khi máy chủ bận (503 retry_later, 409 request_in_progress, mạng). */
export { TEXT_BUSY, useWriteAction } from "../app/idempotency";
export type { WriteAction, WriteActionOptions, WriteResult } from "../app/idempotency";
/** Lỗi API: đổi kết quả client sinh thành dữ liệu hoặc ApiError/NetworkError; câu tiếng Việt cho mọi mã lỗi của hợp đồng. */
export {
  ApiError,
  ERROR_MESSAGES,
  NetworkError,
  TEXT_NETWORK,
  TEXT_UNKNOWN_ERROR,
  errorMessage,
  unwrap,
} from "../app/errors";
export type { ClientResult } from "../app/errors";
/** Lớp lấy dữ liệu: khóa truy vấn theo chủ đề realtime, nối báo hiệu changed/resync vào TanStack Query. */
export {
  TOPICS,
  createQueryClient,
  onRealtimeChanged,
  onRealtimeResync,
  queryKey,
  shouldRetry,
  subscribeChanged,
} from "../app/queryClient";
export type { RealtimeMeta, Topic } from "../app/queryClient";
/** Giờ hiện trên màn hình theo múi Việt Nam: "HH:mm dd/MM". */
export { VN_TIME_ZONE, shortTime } from "../app/time";
/** Menu và định tuyến: mỗi màn tự đăng ký bằng src/screens/<tên>/route.tsx (src/app/loadScreens.ts); menu chỉ hiện màn có quyền. */
export { NAV_GROUPS, allowedScreens, hasPermission, navSections } from "../app/nav";
export type { NavGroup, NavSection, Screen } from "../app/nav";
/** Số đếm cạnh mục menu: màn khai `badge: <NavCount n={…} late={…} />` trong route.tsx. */
export { NavCount } from "../shell/NavCount";
export type { NavCountProps } from "../shell/NavCount";
/** Tỷ lệ nhận, hoàn của một khách và luật "hay hoàn hàng" (danh sách khách, form đơn, gửi hãng, đóng gói). */
export { CustomerBar, oftenReturns } from "./CustomerBar";
/** Ô chọn tỉnh, phường xã theo danh mục hai cấp, gõ để lọc (form đơn, form khách). */
export { AreaField } from "./AreaField";
/** Link mở form Thêm đơn hay một đơn từ màn khác; đóng thì lùi về màn đó. */
export {
  addressFields,
  fromNewOrderLink,
  fromOrderLink,
  newOrderLink,
  orderLink,
  rememberSeed,
  seedFor,
  seedOfCustomer,
  seedOfOrder,
  customerPhone,
} from "./newOrder";
export type { OrderSeed } from "./newOrder";
/** Đường link "đơn của một ô báo cáo" (Báo cáo viết, màn Đơn đọc), kèm tên và cách gộp các cột trạng thái. */
export { orderReportLink, readOrderReport, statusColsText } from "./orderReport";
export type { OrderReportFilter } from "./orderReport";
/** Ô mật khẩu có nút hiện chữ. */
export { PasswordField } from "./PasswordField";
/** Luật mật khẩu của form tạo, đặt lại, đổi mật khẩu. */
export { TEXT_WEAK_PASSWORD, validatePassword } from "./passwordRules";
/** Nguồn đơn: khóa truy vấn và danh sách (kể cả nguồn đã ẩn), popup thêm, đổi tên (màn Nguồn đơn hàng, form đơn). */
export { sourcesKey, useSourceList } from "./sources";
/** Website của shop (tên, tên miền, website mặc định): màn Website, tab Website của sản phẩm. */
export { useWebsites, websitesKey } from "./websites";
export { SourceForm } from "./SourceForm";
