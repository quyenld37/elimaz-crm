// Báo cáo Kho → Tồn theo trạng thái (plan docs/plan/bao-cao.md việc 5): số hiện tại, không chọn ngày. Số, dòng Tổng
// của trang và của mọi trang đều do máy chủ trả.
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InventoryStockRow, InventoryStockTotals } from "../../../api";
import { formatCount, LockedItems, pageNav, pageRange, Pager, useDebounced } from "../../../shared/khung";
import { useReportFilter } from "../useReportFilter";
import { useReportAccess } from "../reportAccess";
import { useStockReport, type StockReportData } from "../reportsApi";
import { ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { AmountCell, CountCell, ProductCell } from "../ReportCells";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { FilterSelect } from "../FilterSelect";
import {
  STOCK_FILTERS,
  stockColumnsFor,
  STOCK_LEVEL,
  stockFilterOf,
  stockWarehouses,
  type StockColumn,
} from "./stockColumns";

/** Một dòng của bảng; dòng Tổng không có sản phẩm và số thứ tự. */
type Sums = Pick<InventoryStockRow, "onHand" | "held" | "inTransit" | "available" | "saleValue" | "costValue">;
interface Line extends Sums, Partial<Omit<InventoryStockRow, keyof Sums>> {
  no?: number;
  /** Số dòng chưa có giá vốn (dòng Tổng). */
  missingCost?: number;
}

/** Tổng các dòng của trang đang xem. */
function sumPage(rows: readonly InventoryStockRow[]): Line {
  const sum = (of: (r: InventoryStockRow) => number | undefined) => rows.reduce((n, r) => n + (of(r) ?? 0), 0);
  return {
    onHand: sum((r) => r.onHand),
    held: sum((r) => r.held),
    inTransit: sum((r) => r.inTransit),
    available: sum((r) => r.available),
    saleValue: sum((r) => r.saleValue),
    costValue: sum((r) => r.costValue),
    missingCost: rows.filter((r) => r.available > 0 && r.costValue === undefined).length,
  };
}

function sumAll(t: InventoryStockTotals): Line {
  return {
    onHand: t.quantity,
    held: t.held,
    inTransit: t.inTransit,
    available: t.available,
    saleValue: t.saleValue,
    costValue: t.costValue ?? 0,
    missingCost: t.missingCostRows ?? 0,
  };
}

function cell(id: string, row: Line, linked: boolean, byWarehouse: boolean) {
  switch (id) {
    case "no":
      return row.no;
    case "product": {
      const { productId, variantId, productName, color, size, sku } = row;
      const to =
        linked && productId !== undefined && variantId !== undefined
          ? `/san-pham?xem=${productId}&tab=kho&con=${variantId}`
          : undefined;
      const name = [productName, color, size].filter(Boolean).join(", ");
      return (
        <ProductCell
          name={name}
          sku={byWarehouse ? `${sku ?? ""} · ${row.warehouseName ?? ""}` : (sku ?? "")}
          to={to}
        />
      );
    }
    case "onHand":
      return <CountCell value={row.onHand} />;
    case "held":
      return <CountCell value={row.held} />;
    case "inTransit":
      return <CountCell value={row.inTransit} />;
    case "available":
      return <CountCell value={row.available} />;
    case "costValue":
      if (row.costValue !== undefined) return <AmountCell value={row.costValue} />;
      return row.available > 0 ? "—" : null; // "—" là chưa có giá vốn; hết hàng bán thì để trống như Nhanh
    case "saleValue":
      return row.saleValue === undefined ? null : <AmountCell value={row.saleValue} />;
    default:
      return null;
  }
}

export function StockReport() {
  const f = useReportFilter();
  const access = useReportAccess();
  const stock = stockFilterOf(f.sp.get("ton"));
  const catalog = access.can("catalog.read");

  // Chữ tìm không nằm trên địa chỉ (DESIGN.md).
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const [size, setSize] = useState("100");
  // Con trỏ mở từng trang đã qua, trừ trang đầu; đổi bộ lọc hay số dòng thì về trang đầu.
  const view = [f.warehouseId, stock, q, size].join("|");
  const [at, setAt] = useState<{ view: string; cursors: string[] }>({ view, cursors: [] });
  const cursors = at.view === view ? at.cursors : [];
  const [allPages, setAllPages] = useState(false);

  const report = useStockReport(
    {
      warehouseId: f.warehouseId,
      stockLevel: STOCK_LEVEL[stock],
      search: q,
      limit: Number(size),
      cursor: cursors.at(-1) ?? "",
    },
    access.known,
  );

  // Xem mọi kho thì mỗi kho một dòng: có từ hai kho thì ghi tên kho để phân biệt.
  const manyWarehouses = new Set(report.data?.page.rows.map((r) => r.warehouseId)).size > 1;
  const specs = stockColumnsFor(access.can).map((c: StockColumn): TableColumn<Line> => ({
    ...c,
    cell: (row) => cell(c.id, row, catalog, manyWarehouses),
  }));
  const columns = useReportColumns("bao-cao.ton-kho", specs);

  const table = (d: StockReportData) => {
    const { rows, nextCursor } = d.page;
    const range = pageRange(cursors.length, size, rows.length);
    const total: Line = allPages ? sumAll(d.totals) : sumPage(rows);
    const summary: SummaryRow = { key: "total", cells: {} };
    for (const s of specs) summary.cells[s.id] = s.cell(total);
    summary.cells.product = (
      <span className="flex flex-col items-start gap-1">
        <span>{allPages ? "Tổng tất cả các trang" : "Tổng trang này"}</span>
        <Button
          variant="outline"
          className="h-auto min-h-9 py-1 text-left whitespace-normal"
          onClick={() => {
            setAllPages(!allPages);
          }}
        >
          {allPages ? "Chỉ tổng trang này" : "Hiển thị tổng tất cả các trang"}
        </Button>
      </span>
    );
    const missing = total.missingCost ?? 0;
    if (missing > 0 && "costValue" in summary.cells) {
      summary.cells.costValue = (
        <TwoLine main={summary.cells.costValue} sub={`${formatCount(missing)} dòng chưa có giá vốn`} />
      );
    }
    return (
      <ReportTable
        c={columns}
        specs={specs}
        rows={rows.map((r, i): Line => ({ ...r, no: range.from + i }))}
        rowKey={(r) => `${r.variantId ?? ""}/${r.warehouseId ?? ""}`}
        summary={[summary]}
        footer={
          <Pager
            {...range}
            total={d.totals.rowCount}
            size={size}
            onSize={setSize}
            {...pageNav(cursors, nextCursor, (next) => {
              setAt({ view, cursors: next });
            })}
          />
        }
      />
    );
  };

  return (
    <ReportFrame
      title="Tồn kho theo sản phẩm"
      noDate
      columns={columns}
      warehouses={(list) => stockWarehouses(list, access)}
      filters={
        <>
          <LockedItems items={["Nhà cung cấp"]} />
          <div className="relative w-72 max-w-full">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Sản phẩm"
              placeholder="Tên, SKU, mã vạch sản phẩm"
              className="h-9 pl-9 max-md:h-11"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </div>
          <FilterSelect
            label="Tồn kho"
            className="w-44"
            value={stock}
            options={STOCK_FILTERS}
            onChange={(v) => {
              f.setParam("ton", v);
            }}
          />
        </>
      }
    >
      <ReportBody
        report={report}
        noDate
        emptyTitle="Không có sản phẩm nào khớp bộ lọc"
        isEmpty={(d) => d.page.rows.length === 0 && cursors.length === 0}
      >
        {table}
      </ReportBody>
    </ReportFrame>
  );
}
