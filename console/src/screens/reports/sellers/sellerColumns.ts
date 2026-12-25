// Cột của báo cáo Sản phẩm → Bán chạy, đúng tên và thứ tự của Nhanh (plan docs/plan/bao-cao.md việc 4), và luật quyền:
// Doanh thu cần report.revenue.read, Lợi nhuận cần catalog.cost.read, Tồn cần report.inventory.read; thứ tự sắp xếp là việc
// của máy chủ.
import type { ColumnSpec, LaterColumn } from "../../../shared/khung";
import { visibleColumns } from "../reportRules";

const REVENUE = "report.revenue.read";

export const SELLER_SORTS = ["sold", "discount", "revenue", "profit"] as const;
export type SellerSort = (typeof SELLER_SORTS)[number];

export interface SellerColumn extends ColumnSpec {
  align?: "right";
  sortable?: boolean;
}

const number = (id: string, label: string, width: number): SellerColumn => ({
  id,
  label,
  width,
  align: "right",
  sortable: SELLER_SORTS.some((s) => s === id),
});

const COLUMNS: readonly SellerColumn[] = [
  { id: "no", label: "#", width: 44, fixed: true },
  // 190 + cột "#" vẫn ghim được trên điện thoại 375.
  { id: "product", label: "Sản phẩm", width: 190, flex: true, locked: true, pin: "start" },
  { id: "image", label: "Ảnh", width: 64 },
  number("onHand", "Tồn", 72),
  number("sold", "SL bán", 104),
  number("soldAmount", "Tổng bán", 128),
  number("returnedAmount", "Tổng trả", 120),
  number("discount", "Chiết khấu", 128),
  number("revenue", "Doanh thu", 136),
  number("profit", "Lợi nhuận", 176),
];

/** Cột chưa làm trong nút Cột; "Doanh thu + VAT" đi theo quyền xem doanh thu. */
export function sellerLater(can: (permission: string) => boolean): LaterColumn[] {
  return can(REVENUE)
    ? [
        { after: "revenue", label: "VAT" },
        { after: "revenue", label: "Doanh thu + VAT" },
      ]
    : [{ after: "discount", label: "VAT" }];
}

export function sellerColumnsFor(can: (permission: string) => boolean): SellerColumn[] {
  return visibleColumns(COLUMNS, can).filter(
    (c) => (c.id !== "onHand" || can("report.inventory.read")) && (c.id !== "revenue" || can(REVENUE)),
  );
}

/** Cột và chiều sắp xếp lấy từ đường link; giá trị lạ hay cột không được xem thì về mặc định: SL bán giảm dần. */
export function sellerSort(
  by: string | null,
  dir: string | null,
  can: (permission: string) => boolean,
): { by: SellerSort; dir: "asc" | "desc" } {
  const found = SELLER_SORTS.find((s) => s === by);
  const hidden = (found === "profit" && !can("catalog.cost.read")) || (found === "revenue" && !can(REVENUE));
  if (found === undefined || hidden) return { by: "sold", dir: "desc" };
  return { by: found, dir: dir === "tang" ? "asc" : "desc" };
}
