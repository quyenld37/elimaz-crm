// Menu "Xuất Excel" của thẻ Tồn (B5, ux-2911): một nút, hai mục: "Xuất bảng tồn này" và "Xuất danh sách sản phẩm…"
// (mục sau chỉ khi được xem tồn và xuất ở phạm vi toàn shop). Không có quyền xuất toàn shop: không có menu.
import { useState } from "react";
import { ActionMenu, type ActionMenuItem } from "../../ui";
import { ProductsExportDialog } from "./ProductsExportButton";
import { useReportAccess } from "./reportAccess";
import type { ExportRun } from "./useRunNotice";

export function StockExportMenu({ exp, disabled }: { exp: ExportRun; disabled: boolean }) {
  const access = useReportAccess();
  const [products, setProducts] = useState(false);
  if (!access.canExport) return null;
  const busy = disabled || exp.pending;
  const items: ActionMenuItem[] = [
    {
      label: "Xuất bảng tồn này",
      onSelect: exp.start,
      ...(busy ? { disabledReason: "Đang tải số liệu" } : {}),
    },
    ...(access.inventoryAll
      ? [
          {
            label: "Xuất danh sách sản phẩm…",
            onSelect: () => {
              setProducts(true);
            },
          },
        ]
      : []),
  ];
  return (
    <>
      <ActionMenu label="Xuất Excel" items={items} />
      {products && (
        <ProductsExportDialog
          onClose={() => {
            setProducts(false);
          }}
        />
      )}
    </>
  );
}
