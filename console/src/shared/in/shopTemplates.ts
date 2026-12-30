// Mẫu in shop tự sửa: màn Mẫu in ghi, hộp In của Đơn hàng đọc (docs/plan/cai-dat.md, việc 5).
import { useQuery } from "@tanstack/react-query";
import { getPrintTemplates, type PrintKeyword, type PrintTemplate } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { PrintKind } from "./printTemplates";

/** Chữ {{ten}}; hình {{{ten}}}; phần lặp {{#ten}}…{{/ten}}. `list`: chỉ dùng được bên trong phần lặp này. */
export type Keyword = PrintKeyword;
export type { PrintTemplate };

export const templatesKey = queryKey("settings.print-templates");

/** Chỉ cần đăng nhập: ai in phiếu cũng đọc được. */
export const usePrintTemplates = () =>
  useQuery({
    queryKey: templatesKey,
    queryFn: () => unwrap(getPrintTemplates()),
    select: (r) => r.items,
  });

/** Loại phiếu với mẫu và số bản của shop. `templates` là null: người in chọn dùng mẫu gốc. */
export function withShopTemplate(kind: PrintKind, templates: readonly PrintTemplate[] | null): PrintKind {
  const t = templates?.find((x) => x.kind === kind.key);
  return t === undefined ? kind : { ...kind, body: t.body ?? kind.body, copies: t.copies };
}
