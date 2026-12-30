// Chỗ màn Bán lẻ cần mà API chưa có (docs/plan/kenh-ban.md, việc A2; máy chủ làm ở A9). Nối API thì dùng client sinh rồi
// xóa tệp này. Đường và thân dưới đây là ĐỀ XUẤT, chưa có trong openapi.yaml; bộ giả: console/qa/fakeQuay.ts.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/** Quyền tạm: dùng quyền lên đơn tới khi máy chủ có quyền "Bán tại quầy" riêng (việc A9; docs/quyen.md phải khớp mã Go). */
export const PERM_POS_SELL = "order.create";
// Máy chủ phải tự chặn, không tin màn hình: lineDiscount hoặc orderDiscount khác 0 mà thiếu order.discount, hoặc unitPrice
// khác giá đang chạy mà thiếu order.price → 403 forbidden. Cùng Idempotency-Key gửi lại → trả kết quả đã lưu.

/** Ca đang mở của quầy. */
export interface PosShift {
  id: string;
  openedAt: string;
  /** Tiền đầu ca. */
  openingCash: number;
  openedByName: string;
}

/** Lệnh ghi của quầy: POST kèm khóa chống ghi trùng, máy chủ trả 201. */
const write = <T>(url: string, key: string, body: unknown) =>
  unwrap(
    client.post<{ 201: T }>({ url, body, headers: { "Content-Type": "application/json", "Idempotency-Key": key } }),
  );

/** GET /api/v1/pos/shifts/current: ca đang mở, chưa mở thì shift là null. */
export const getCurrentShift = () =>
  unwrap(client.get<{ 200: { shift: PosShift | null } }>({ url: "/api/v1/pos/shifts/current" }));

/** POST /api/v1/pos/shifts: Tiền vào ca, mở ca. Đang có ca mở → 409 shift_already_open. */
export const openShift = (key: string, body: { openingCash: number }) =>
  write<PosShift>("/api/v1/pos/shifts", key, body);

export interface PosSaleLine {
  variantId: string;
  qty: number;
  /** Đơn giá nhân viên thấy lúc bấm Lưu (đã trừ chiến dịch); máy chủ thấy giá khác → 409 campaign_changed. */
  unitPrice: number;
  lineDiscount: number;
}

export interface PosSaleRequest {
  lines: PosSaleLine[];
  orderDiscount: number;
  couponCode?: string;
  /** Số mã giảm màn hình đang hiện; máy chủ tính lại, khác thì 422 coupon_rejected. */
  couponDiscount: number;
  /** Tổng thanh toán màn hình đang hiện. */
  grandTotal: number;
  /** Tiền ghi thu, cộng lại phải bằng grandTotal; thiếu → 422 payment_short. */
  payment: { cash: number; bankTransfer: number; tendered: number };
  sellerId?: string;
  note?: string;
  /** Không gửi là "Khách lẻ". Có customerId là khách cũ; không có mà có SĐT là tạo khách mới. */
  customer?: {
    customerId?: string;
    phone?: string;
    name?: string;
    gender?: string;
    birthday?: string;
    sourceId?: string;
    address?: string;
    note?: string;
  };
}

/** Hóa đơn vừa ghi: một đơn kênh Cửa hàng, trạng thái Thành công. */
export interface PosSale {
  orderId: string;
  /** Mã đơn DH… */
  code: string;
  grandTotal: number;
}

/**
 * POST /api/v1/pos/sales: bán tại quầy, một lần ghi (tạo hóa đơn, trừ tồn, ghi thu, gắn ca). Lỗi đề xuất:
 * 409 shift_not_open; 409 insufficient_stock {variantId, available}; 409 campaign_changed; 422 coupon_rejected
 * {reason}; 422 payment_short.
 */
export const createPosSale = (key: string, body: PosSaleRequest) => write<PosSale>("/api/v1/pos/sales", key, body);
