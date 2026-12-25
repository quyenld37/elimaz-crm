// Chỗ màn Mẫu in cần mà API chưa có (PR CD-3). Đọc mẫu đang dùng nằm ở shared/in/shopTemplates.ts vì hộp In cũng đọc.
import { client } from "../../api/client.gen";
import type { Actor } from "../../api";
import { unwrap } from "../../app/errors";
import type { PrintKey } from "../../shared/in/printTemplates";
import { TEMPLATES_URL, type PrintTemplate } from "../../shared/in/shopTemplates";

/** `body` null: về mẫu gốc. `version` cũ → 409. */
export interface SaveTemplate {
  kind: PrintKey;
  body: string | null;
  copies: number;
  version: number;
}

export interface PrintVersion {
  id: string;
  kind: PrintKey;
  version: number;
  createdBy: Actor;
  createdAt: string;
}

/** `from` tính cả, `to` không tính; dạng ISO. */
export interface HistoryFilter {
  kind?: PrintKey;
  createdBy?: string;
  from?: string;
  to?: string;
}

export const savePrintTemplate = (key: string, { kind, ...body }: SaveTemplate) =>
  unwrap(
    client.put<{ 200: PrintTemplate }>({
      url: `${TEMPLATES_URL}/{kind}`,
      path: { kind },
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

/** Bản mới nhất đứng đầu. */
export const listPrintHistory = async (query: HistoryFilter) =>
  (
    await unwrap(
      client.get<{ 200: { items: PrintVersion[] } }>({ url: `${TEMPLATES_URL}/history`, query: { ...query } }),
    )
  ).items;

/** Nội dung một bản và bản ngay trước nó; null là mẫu gốc. */
export const getPrintVersion = (id: string) =>
  unwrap(
    client.get<{ 200: { body: string | null; previous: string | null } }>({
      url: `${TEMPLATES_URL}/history/{id}`,
      path: { id },
    }),
  );
