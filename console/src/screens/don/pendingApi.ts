// Chỗ màn Đơn hàng cần mà API chưa có (plan docs/plan/don-hang.md, việc 9). Mọi trường là tùy chọn nên dữ liệu thật vẫn
// gán được, thiếu thì màn để trống. Làm việc 9 xong: bổ sung openapi.yaml, sinh lại client rồi xóa tệp này.
//
// Ngoài các trường dưới đây còn hai chỗ lọc: cancelKind đi cùng label phải giữ các nhãn chưa hủy (tab con "Hết hàng" gồm
// đơn đang chờ hàng và đơn đã hủy vì hết hàng); listReturns cần q, createdFrom, orderId; countOrders cần carrierKey.
import type {
  Actor,
  Address,
  CreateReturnRequest,
  Order,
  OrderItem,
  OrderLabel,
  OrderListItem,
  ProductCover,
  Return,
  ReturnItem,
  Shipment,
  VariantSearchHit,
} from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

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
};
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
};
export type NewReturn = CreateReturnRequest & { returnFee?: number };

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
