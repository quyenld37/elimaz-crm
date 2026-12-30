// Chỗ các màn bán tại quầy cần mà API chưa có (docs/plan/kenh-ban.md, việc A2 đến A6; máy chủ làm ở A9). Nối API thì dùng
// client sinh rồi xóa tệp này. Đường và thân dưới đây là ĐỀ XUẤT, chưa có trong openapi.yaml; bộ giả: console/qa/fakeQuay.ts.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/** Quyền tạm: dùng quyền lên đơn tới khi máy chủ có quyền "Bán tại quầy" riêng (việc A9; docs/quyen.md phải khớp mã Go). */
export const PERM_POS_SELL = "order.create";
/** Quyền tạm của Trả hàng tại quầy: xem dùng quyền xem phiếu trả, lập phiếu dùng quyền lập phiếu trả của Đơn hàng. */
export const PERM_POS_RETURN_READ = "order.return.read";
export const PERM_POS_RETURN = "order.return";
/** Quyền tạm của Kết ca, Thêm chi phí khác, Lịch sử kết ca: cùng quyền bán tới khi có quyền "Kết ca" riêng. */
export const PERM_POS_SHIFT = PERM_POS_SELL;
/** Quyền tạm của Báo cáo kết ca: như báo cáo Doanh thu (xem doanh thu, kèm quyền xem số liệu bán hàng). */
export const PERM_POS_SHIFT_REPORT = "report.revenue.read";
export const PERM_POS_SHIFT_REPORT_ALSO = "report.sales.read";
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

/** Lệnh đọc của quầy; tham số trống thì không gửi. */
const read = <T>(url: string, query: Readonly<Record<string, string | number | undefined>> = {}) =>
  unwrap(client.get<{ 200: T }>({ url, query }));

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
  /**
   * Đổi hàng: trừ tiền của một phiếu trả tại quầy vào hóa đơn này. payment.cash + payment.bankTransfer + amount phải bằng
   * grandTotal. Máy chủ ghi `amount` là tiền thu cùng hình thức với tiền đã chi hoàn của phiếu trả (phiếu chi hoàn đã ghi
   * đủ lúc lưu phiếu), nên tiền trong ca chỉ đổi đúng phần chênh. Phiếu đã dùng → 409 return_credit_used; amount lớn hơn
   * tiền trả khách của phiếu → 422 return_credit_exceeds.
   */
  returnCredit?: { returnId: string; amount: number };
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
 * 409 shift_not_open; 409 shift_stale (ca mở từ hôm trước chưa kết); 409 insufficient_stock {variantId, available}; 409 campaign_changed; 422 coupon_rejected
 * {reason}; 422 payment_short.
 */
export const createPosSale = (key: string, body: PosSaleRequest) => write<PosSale>("/api/v1/pos/sales", key, body);

// ---- Việc A3, A4: hóa đơn bán lẻ đã lưu.
// Plan ghi "dùng danh sách đơn sẵn có, lọc kênh Cửa hàng". Dòng của GET /api/v1/orders chưa có từng món, chiết khấu, người
// tạo, hình thức thanh toán, ca, số đã trả, nên màn giả đọc qua hai đường đề xuất dưới đây. A9 chọn: bổ sung các trường
// này vào danh sách đơn (lọc channel=store), hoặc giữ đường riêng.

export interface PosBillLine {
  /** Mã dòng của hóa đơn, dùng khi trả hàng. */
  id: string;
  variantId: string;
  sku: string;
  name: string;
  color: string;
  size: string;
  thumbnail?: string;
  unitPrice: number;
  qty: number;
  /** Chiết khấu của dòng. */
  discount: number;
  /** Thành tiền của dòng: qty × unitPrice − discount. */
  total: number;
  /** Tiền khách thật trả cho dòng, sau cả chiết khấu hóa đơn và mã giảm giá (để tính tiền trả hàng). */
  netTotal: number;
  /** Số đã trả ở mọi phiếu trả. */
  returnedQty: number;
  /** Tiền đã trả lại cho dòng này. */
  refunded: number;
}

export type PosReturnState = "none" | "partial" | "full";

export interface PosBill {
  id: string;
  /** Mã đơn DH… */
  code: string;
  createdAt: string;
  /** Người tạo. */
  createdByName: string;
  /** NV bán hàng. */
  sellerName: string;
  customerId?: string;
  customerCode?: string;
  /** Rỗng là Khách lẻ. */
  customerName: string;
  customerPhone?: string;
  lines: PosBillLine[];
  /** Tổng tiền: cộng Thành tiền các dòng. */
  goods: number;
  orderDiscount: number;
  couponCode?: string;
  couponDiscount: number;
  grandTotal: number;
  payment: {
    /** Tiền mặt ghi thu. */
    cash: number;
    bankTransfer: number;
    /** Tiền mặt khách đưa. */
    tendered: number;
    /** Tiền thừa trả khách. */
    change: number;
    /** Trừ tiền trả hàng (đổi hàng); 0 là không có. */
    returnCredit: number;
  };
  /** Phiếu trả đã trừ tiền vào hóa đơn này. */
  creditFrom?: { id: string; code: string };
  note: string;
  shiftId: string;
  shiftOpenedAt: string;
  returnState: PosReturnState;
  /** Các phiếu trả của hóa đơn, cũ trước. */
  returns: { id: string; code: string; refundAmount: number; createdAt: string }[];
  /** Lịch sử, cũ trước. */
  history: { at: string; byName: string; text: string }[];
}

export interface Page<T> {
  items: T[];
  /** Còn thì chưa phải hết danh sách. */
  nextCursor?: string;
}

export interface PosBillQuery {
  /** ID hóa đơn (DH…), khớp một phần. */
  code?: string;
  /** SĐT khách, đủ số; không ghi vào log. */
  phone?: string;
  /** Tên hoặc SĐT khách; không ghi vào log. */
  customer?: string;
  /** Tên hoặc mã sản phẩm. */
  product?: string;
  createdFrom?: string;
  createdTo?: string;
  limit: number;
  cursor?: string;
}

/** GET /api/v1/pos/sales: hóa đơn bán lẻ, mới nhất trước. Thiếu quyền → 403 forbidden. */
export const listPosSales = (q: PosBillQuery) => read<Page<PosBill>>("/api/v1/pos/sales", { ...q });

/** GET /api/v1/pos/sales/{id}: một hóa đơn. Không có → 404 not_found. */
export const getPosSale = (id: string) => read<PosBill>(`/api/v1/pos/sales/${encodeURIComponent(id)}`);

// ---- Việc A5: trả hàng tại quầy.

export type PosRefundMethod = "cash" | "bank_transfer";

export interface PosReturnLine {
  id: string;
  /** Dòng của hóa đơn gốc. */
  saleLineId: string;
  sku: string;
  name: string;
  color: string;
  size: string;
  thumbnail?: string;
  unitPrice: number;
  qty: number;
  /** Phần giảm giá của số trả này: qty × unitPrice − refund. */
  discount: number;
  /** Trả lại: tiền trả cho dòng. */
  refund: number;
}

export interface PosReturn {
  id: string;
  /** Mã phiếu trả. */
  code: string;
  createdAt: string;
  createdByName: string;
  saleId: string;
  saleCode: string;
  customerId?: string;
  customerCode?: string;
  customerName: string;
  customerPhone?: string;
  lines: PosReturnLine[];
  /** Trả lại: cộng các dòng. */
  goods: number;
  /** Phí trả hàng. */
  fee: number;
  /** Tiền trả khách: goods − fee. */
  refundAmount: number;
  method: PosRefundMethod;
  note: string;
  shiftId: string;
  /** Hóa đơn mới đã trừ tiền của phiếu này (đổi hàng); mỗi phiếu chỉ trừ một lần. */
  creditUsedBy?: { id: string; code: string };
}

export interface PosReturnRequest {
  saleId: string;
  lines: { saleLineId: string; qty: number }[];
  fee: number;
  /** Tiền trả khách màn hình đang hiện; máy chủ tính lại, khác thì 422 refund_mismatch. */
  refundAmount: number;
  method: PosRefundMethod;
  note?: string;
}

/** GET /api/v1/pos/returns: phiếu trả tại quầy, mới nhất trước; lọc như danh sách hóa đơn. */
export const listPosReturns = (q: PosBillQuery) => read<Page<PosReturn>>("/api/v1/pos/returns", { ...q });

/**
 * POST /api/v1/pos/returns: trả hàng tại quầy, một lần ghi (phiếu trả, nhập lại kho, phiếu chi hoàn, gắn ca). Lỗi đề
 * xuất: 409 shift_not_open; 409 shift_stale; 409 sale_fully_returned; 422 return_exceeds {saleLineId, returnable};
 * 422 fee_exceeds; 422 refund_mismatch.
 */
export const createPosReturn = (key: string, body: PosReturnRequest) =>
  write<PosReturn>("/api/v1/pos/returns", key, body);

// ---- Việc A6: ca làm việc.

/** Các khoản máy chủ cộng cho một ca. */
export interface PosShiftTotals {
  /** Số hóa đơn bán. */
  saleCount: number;
  /** Tổng doanh thu: cộng Tổng thanh toán các hóa đơn. */
  revenue: number;
  /** Tiền mặt bán được. */
  cashSales: number;
  /** Chuyển khoản. */
  bankSales: number;
  /** Trả hàng bằng tiền mặt. */
  cashRefunds: number;
  /** Trả hàng bằng chuyển khoản. */
  bankRefunds: number;
  /** Chi phí khác. */
  expenses: number;
}

export interface PosShiftExpense {
  id: string;
  at: string;
  amount: number;
  reason: string;
  byName: string;
}

/** Ca đang mở kèm số máy tính, cho form Kết ca. */
export interface PosShiftSummary {
  shift: PosShift;
  totals: PosShiftTotals;
  expenses: PosShiftExpense[];
}

/** Ca đã kết: không sửa được nữa. */
export interface PosClosedShift {
  id: string;
  openedAt: string;
  closedAt: string;
  /** Thu ngân. */
  cashierName: string;
  openingCash: number;
  totals: PosShiftTotals;
  /** Tiền bàn giao thực tế. */
  countedCash: number;
  note: string;
}

/** GET /api/v1/pos/shifts/{id}: số máy tính của một ca đang mở. */
export const getShiftSummary = (id: string) => read<PosShiftSummary>(`/api/v1/pos/shifts/${encodeURIComponent(id)}`);

/** POST /api/v1/pos/shifts/{id}/expenses: Thêm chi phí khác, trừ vào tiền mặt trong ca. Ca đã kết → 409 shift_closed. */
export const addShiftExpense = (key: string, body: { shiftId: string; amount: number; reason: string }) =>
  write<PosShiftExpense>(`/api/v1/pos/shifts/${encodeURIComponent(body.shiftId)}/expenses`, key, {
    amount: body.amount,
    reason: body.reason,
  });

export interface CloseShiftRequest {
  shiftId: string;
  /** Tiền bàn giao thực tế. */
  countedCash: number;
  /** Tiền mặt cuối ca màn hình đang hiện; trong lúc đếm có hóa đơn, phiếu trả hay chi phí mới → 409 shift_changed. */
  expectedCash: number;
  /** Bắt buộc khi chênh lệch khác 0; thiếu → 422 note_required. */
  note?: string;
}

/** POST /api/v1/pos/shifts/{id}/close: Kết ca. Ca đã kết → 409 shift_closed. */
export const closeShift = (key: string, body: CloseShiftRequest) =>
  write<PosClosedShift>(`/api/v1/pos/shifts/${encodeURIComponent(body.shiftId)}/close`, key, {
    countedCash: body.countedCash,
    expectedCash: body.expectedCash,
    ...(body.note === undefined ? {} : { note: body.note }),
  });

/** Tổng của mọi ca khớp bộ lọc (không chỉ trang đang xem), cho bốn ô của Báo cáo kết ca. */
export interface PosShiftReportSummary extends PosShiftTotals {
  shiftCount: number;
  /** Tổng Chênh lệch ca. */
  variance: number;
}

/**
 * GET /api/v1/pos/shifts: các ca đã kết, mới nhất trước; `from`, `to` là ngày kết ca (2026-12-30, giờ Việt Nam). Dùng cho
 * Lịch sử kết ca và Báo cáo kết ca.
 */
export const listClosedShifts = (q: { from?: string; to?: string; limit: number; cursor?: string }) =>
  read<Page<PosClosedShift> & { summary: PosShiftReportSummary }>("/api/v1/pos/shifts", { ...q });
