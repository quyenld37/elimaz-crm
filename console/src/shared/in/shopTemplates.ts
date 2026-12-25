// Mẫu in shop tự sửa: màn Mẫu in ghi, hộp In của Đơn hàng đọc (docs/plan/cai-dat.md, việc 5).
// API chưa có trên nhánh này (plan docs/plan/ky-thuat/cai-dat-may-chu.md, PR CD-3): gộp xong thì thay bằng client sinh.
import { useQuery } from "@tanstack/react-query";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { PrintKey, PrintKind } from "./printTemplates";

export interface Keyword {
  key: string;
  label: string;
  group: string;
  /** Chữ {{ten}}; hình {{{ten}}}; phần lặp {{#ten}}…{{/ten}}. */
  type: "text" | "image" | "list";
  /** Có: chỉ dùng được bên trong phần lặp này. */
  list?: string;
}

export interface PrintTemplate {
  kind: PrintKey;
  /** null: đang dùng mẫu gốc của CRM. */
  body: string | null;
  copies: number;
  /** 0: chưa lưu lần nào. */
  version: number;
  keywords: Keyword[];
}

export const TEMPLATES_URL = "/api/v1/settings/print-templates";
export const templatesKey = queryKey("settings.print-templates");

/** Chỉ cần đăng nhập: ai in phiếu cũng đọc được. */
export const usePrintTemplates = () =>
  useQuery({
    queryKey: templatesKey,
    queryFn: () => unwrap(client.get<{ 200: { items: PrintTemplate[] } }>({ url: TEMPLATES_URL })),
    select: (r) => r.items,
  });

/** Loại phiếu với mẫu và số bản của shop. `templates` là null: người in chọn dùng mẫu gốc. */
export function withShopTemplate(kind: PrintKind, templates: readonly PrintTemplate[] | null): PrintKind {
  const t = templates?.find((x) => x.kind === kind.key);
  return t === undefined ? kind : { ...kind, body: t.body ?? kind.body, copies: t.copies };
}
