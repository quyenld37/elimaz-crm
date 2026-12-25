// Chỗ màn Đơn hàng cần mà API chưa có (plan docs/plan/don-hang.md, việc 9). Mọi trường là tùy chọn nên dữ liệu thật vẫn
// gán được, thiếu thì màn để trống. Làm việc 9 xong: bổ sung openapi.yaml, sinh lại client rồi xóa tệp này.
//
// Ngoài các trường dưới đây còn hai chỗ lọc: cancelKind đi cùng label phải giữ các nhãn chưa hủy (tab con "Hết hàng" gồm
// đơn đang chờ hàng và đơn đã hủy vì hết hàng); listReturns cần q, createdFrom, orderId; countOrders cần carrierKey.
import type {
  Actor,
  Address,
  CancelReason,
  CreateOrderRequest,
  CreateReturnRequest,
  ListOrdersData,
  Order,
  OrderCancelKind,
  OrderItem,
  OrderLabel,
  OrderListItem,
  ProductCover,
  Return,
  ReturnItem,
  ShipAddress,
  Shipment,
  UpdateOrderRequest,
  VariantSearchHit,
} from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { NO_STAFF, type DateBasis, type OrderReportFilter, type StatusCol } from "../../shared/orderReport";
import type { CancelKind, CancelReasonKey } from "./cancelReasons";

export interface ListLine {
  name: string;
  sku: string;
  qty: number;
  unitPrice: number;
  lineDiscount?: number;
  thumbnail?: ProductCover;
}
export type OrderRow = OrderListItem & {
  lines?: ListLine[];
  discountTotal?: number;
  shipAddress?: Address;
  carrierNote?: string;
  /** Nhãn trước khi gửi hãng (label = sending) hoặc trước khi báo hãng hủy (label = cancel_requested). */
  labelBefore?: OrderLabel;
  /** Đơn khách trả lại hàng, sinh từ phiếu trả; đọc qua returnLinkOf (returnRules.ts). */
  kind?: "customer_return";
  sourceOrderId?: string;
  sourceOrderCode?: string;
};
/**
 * Chi tiết đơn ngoài phạm vi xem nhưng được mở nhờ công tắc "Chi tiết đơn hàng" (PQ-5): readOnly = true, mọi lệnh ghi
 * trên đơn bị 403. Hợp đồng PQ-5 chưa có trường này.
 */
export type ScopedOrder = Order & { readOnly?: boolean };
/** Khối lượng một cái, gram: bảng sản phẩm ở tab In & đóng gói. */
export type PackItem = OrderItem & { weightGrams?: number };
export type VariantHit = VariantSearchHit & { thumbnail?: ProductCover; available?: number };
/** Mã in trên phiếu gửi của SPX. */
export type LabelShipment = Shipment & { sortCode?: string; returnSortCode?: string; zoneCode?: string };

export type ReturnLine = ReturnItem & {
  name?: string;
  sku?: string;
  unitPrice?: number;
  discount?: number;
  thumbnail?: ProductCover;
};
export type ReturnRow = Omit<Return, "items"> & {
  items: ReturnLine[];
  returnFee?: number;
  orderCode?: string;
  customerName?: string;
  customerPhone?: string;
  createdBy?: Actor;
  /** Đơn trả sinh từ phiếu này. */
  returnOrderId?: string;
  returnOrderCode?: string;
};
/** refundAmount: số cần trả khách nhân viên sửa tay; bỏ trống thì máy chủ tính từ tiền hàng trả trừ phí. */
export type NewReturn = CreateReturnRequest & { returnFee?: number; refundAmount?: number };

/** PQ-6 cho bỏ shipAddress.phone khi sửa đơn (giữ số cũ); hợp đồng hiện tại còn bắt buộc. */
export type UpdateOrderPatch = Omit<UpdateOrderRequest, "shipAddress"> & {
  shipAddress?: Omit<ShipAddress, "phone"> & { phone?: string };
};
/**
 * Thân createOrder theo PQ-1, PQ-6: copiedFromOrderId khi copy đơn; SĐT đang che thì bỏ shipAddress.phone, máy chủ lấy
 * số thật. Hợp đồng hiện tại chưa có hai điều này.
 */
export type CreateOrderBody = Omit<CreateOrderRequest, "shipAddress"> & {
  shipAddress?: Omit<ShipAddress, "phone"> & { phone?: string };
  copiedFromOrderId?: string;
  /** SĐT đang che lấy từ một dòng đơn: máy chủ lấy đúng số người nhận của đơn đó. */
  phoneFromOrderId?: string;
};
export const postOrder = (key: string, body: CreateOrderBody) =>
  unwrap(
    client.post<{ 201: Order }>({
      url: "/api/v1/orders",
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

export const patchOrder = (key: string, id: string, body: UpdateOrderPatch) =>
  unwrap(
    client.patch<{ 200: Order }>({
      url: "/api/v1/orders/{id}",
      path: { id },
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

/** Mở lại đơn đã hủy, đơn về Đã xác nhận. dropCoupon: bỏ mã giảm giá cũ (mã hết hạn hoặc hết lượt). */
export const reopenOrder = (key: string, b: { id: string; version: number; dropCoupon?: boolean }) =>
  unwrap(
    client.post<{ 200: Order }>({
      url: "/api/v1/orders/{id}/reopen",
      path: { id: b.id },
      body: { version: b.version, ...(b.dropCoupon === true ? { dropCoupon: true } : {}) },
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

/** Hủy đơn theo kiểu và lý do của Nhanh. Đơn đã gửi hãng thì không gửi kind: máy chủ báo hãng hủy. */
export const cancelOrderV2 = (
  key: string,
  b: { id: string; version: number; kind?: CancelKind; reason: CancelReasonKey; note?: string },
) =>
  unwrap(
    client.post<{ 200: Order }>({
      url: "/api/v1/orders/{id}/cancel",
      path: { id: b.id },
      body: {
        version: b.version,
        reason: b.reason,
        ...(b.kind === undefined ? {} : { kind: b.kind }),
        ...(b.note === undefined ? {} : { note: b.note }),
      },
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

/** Xóa đơn: chỉ đơn chưa gửi hãng hoặc đơn hủy không còn mã vận đơn; khác thì 422 order_not_deletable. */
export const deleteOrder = (key: string, b: { id: string; version: number }) =>
  unwrap(
    client.post<{ 204: undefined }>({
      url: "/api/v1/orders/{id}/delete",
      path: { id: b.id },
      body: { version: b.version },
      headers: { "Idempotency-Key": key },
    }),
  );

/** Một dòng của Lịch sử sửa xóa: đơn lúc bị xóa. */
export interface DeletedOrder {
  id: string;
  orderCode: string;
  deletedAt: string;
  deletedBy?: Actor;
  customerName: string;
  shipAddress?: Address;
  label: OrderLabel;
  labelBefore?: OrderLabel;
  cancelKind?: OrderCancelKind;
  cancelReason?: CancelReason;
}
export const listOrderDeleteLog = (query: { limit: number; cursor?: string }) =>
  unwrap(client.get<{ 200: { items: DeletedOrder[]; nextCursor?: string } }>({ url: "/api/v1/deleted-orders", query }));

/** Bộ lọc của một ô báo cáo trên listOrders, countOrders (BC-4 thêm reportColumn, dateBasis; các trường kia đi cùng). */
export type ReportListQuery = Pick<
  NonNullable<ListOrdersData["query"]>,
  "warehouseId" | "trafficSourceId" | "channel" | "careBy"
> & {
  reportColumn: StatusCol[];
  dateBasis: DateBasis;
  /** "2026-12-25", giờ Việt Nam, tính cả hai đầu, theo dateBasis. */
  reportFrom: string;
  reportTo: string;
  unassigned?: boolean;
  pageId?: string;
};
export function reportListQuery(f: OrderReportFilter): ReportListQuery {
  return {
    reportColumn: [...f.cols],
    dateBasis: f.basis,
    reportFrom: f.from,
    reportTo: f.to,
    ...(f.warehouseId === undefined ? {} : { warehouseId: f.warehouseId }),
    ...(f.sourceId === undefined ? {} : { trafficSourceId: [f.sourceId] }),
    ...(f.channel === undefined ? {} : { channel: [f.channel] }),
    ...(f.careBy === undefined ? {} : f.careBy === NO_STAFF ? { unassigned: true } : { careBy: f.careBy }),
    ...(f.pageId === undefined ? {} : { pageId: f.pageId }),
  };
}
