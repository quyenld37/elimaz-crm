// Sửa, xóa phiếu đã ghi sổ (KHO-5) chưa có trong client sinh của nhánh này. KHO-5 vào main thì thay thân hai hàm bằng
// client sinh, EditLineBody bằng EditStockDocumentLine.
import type { StockDocument, StockDocumentParty } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export interface EditLineBody {
  variantId: string;
  quantity: number;
  /** Không gửi: giữ giá cũ; null: bỏ giá. */
  unitCost?: number | null;
}

const writeHeaders = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const editPostedStockDocument = (
  key: string,
  { id, ...body }: { id: string; version: number; party: StockDocumentParty; note: string; lines: EditLineBody[] },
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
