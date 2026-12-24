// Chỗ màn Kho cần mà API chưa có (plan docs/plan/ky-thuat/kho-hang-man-hinh.md, việc 7). Làm việc 7: thay bằng client
// sinh rồi xóa phần tương ứng.
import type { CreateStockDocumentRequest, StockDocument, StockDocumentVersion } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import type { MoveLine, MoveSource } from "../../shared/moveLine";

export type Party = "supplier" | "other";

export interface MoveRow {
  key: string;
  code: string;
  at: string;
  warehouseId: string;
  warehouseName: string;
  direction: "in" | "out";
  source: MoveSource;
  skus: number;
  /** Luôn dương, dấu lấy từ direction. */
  units: number;
  total?: number;
  note: string;
  createdByName?: string;
  customerName?: string;
  orderCode?: string;
  /** Mã nội bộ của đơn, để mở đúng đơn (`/don?don=`). */
  orderId?: string;
  documentId?: string;
  stocktakeId?: string;
  editable: boolean;
}
export interface MoveItem {
  variantId: string;
  productId: string;
  sku: string;
  productName: string;
  color: string;
  size: string;
  quantity: number;
  unitPrice?: number;
  total?: number;
  image?: string;
}
export interface MoveQuery {
  warehouseId?: string;
  code?: string;
  direction?: "in" | "out";
  source?: MoveSource;
  from?: string;
  to?: string;
  cursor?: string;
  limit: number;
}

const writeHeaders = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const listStockMoves = (q: MoveQuery) =>
  unwrap(
    client.get<{ 200: { items: MoveRow[]; total: number; nextCursor?: string } }>({
      url: "/api/v1/inventory/moves",
      query: { ...q },
    }),
  );
export const getStockMove = (key: string) =>
  unwrap(
    client.get<{ 200: MoveRow & { lines: MoveItem[]; version?: number } }>({
      url: "/api/v1/inventory/moves/{key}",
      path: { key },
    }),
  );
export const listStockMoveLines = (q: MoveQuery & { variantId?: string; productId?: string }) =>
  unwrap(
    client.get<{ 200: { items: MoveLine[]; total: number; nextCursor?: string } }>({
      url: "/api/v1/inventory/move-lines",
      query: { ...q },
    }),
  );

export interface EditLineBody {
  variantId: string;
  quantity: number;
  /** Không gửi: giữ giá cũ; null: bỏ giá. */
  unitCost?: number | null;
}
export const editPostedStockDocument = (
  key: string,
  { id, ...body }: { id: string; version: number; party: Party; note: string; lines: EditLineBody[] },
) =>
  unwrap(
    client.put<{ 200: StockDocument }>({
      url: "/api/v1/inventory/documents/{id}/posted",
      path: { id },
      body,
      headers: writeHeaders(key),
    }),
  );
export const deletePostedStockDocument = (key: string, { id, version }: { id: string; version: number }) =>
  unwrap(
    client.post<{ 204: Record<string, never> }>({
      url: "/api/v1/inventory/documents/{id}/delete",
      path: { id },
      body: { version },
      headers: writeHeaders(key),
    }),
  );

export type NewDocument = CreateStockDocumentRequest & { party: Party };
export type PostDocument = StockDocumentVersion & { updateImportPrice?: boolean };
