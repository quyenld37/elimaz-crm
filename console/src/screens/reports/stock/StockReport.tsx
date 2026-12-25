// Báo cáo Kho → Tồn theo trạng thái (plan docs/plan/bao-cao.md việc 5): số hiện tại, không chọn ngày. Số, dòng Tổng
// của trang và của mọi trang đều do máy chủ trả.
import { useState } from "react";
import { Link } from "react-router";
import { Search } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCount, LockedItems, Money, Pager, useDebounced } from "../../../shared/khung";
import { FilterSelect } from "../FilterSelect";
import { usePendingReport, type StockReport as Data, type StockRow } from "../pendingApi";
import { useReportAccess } from "../reportAccess";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { useReportFilter } from "../useReportFilter";
import { STOCK_FILTERS, stockColumnsFor, stockFilterOf, stockWarehouses, type StockColumn } from "./stockColumns";

interface Line extends StockRow {
  /** Thứ tự trong cả danh sách; dòng Tổng không có. */
  no?: number;
}

const amount = (value: number) => <Money value={value} {...(value < 0 ? { className: "text-destructive" } : {})} />;

function count(value: number) {
  return <span className={cn(value < 0 && "text-destructive")}>{formatCount(value)}</span>;
}

function cell(id: string, row: Line, linked: boolean) {
  switch (id) {
    case "no":
      return row.no;
    case "product": {
      const name = <span className="line-clamp-3 font-semibold break-words">{row.name}</span>;
      return (
        <span className="flex flex-col">
          {linked && row.productId !== undefined ? (
            <Link
              to={`/san-pham?xem=${row.productId}&tab=kho&con=${row.variantId}`}
              className="text-primary-strong hover:underline"
            >
              {name}
            </Link>
          ) : (
            name
          )}
          <span className="text-xs break-all text-foreground-mid tabular-nums">{row.sku}</span>
        </span>
      );
    }
    case "onHand":
      return count(row.onHand);
    case "held":
      return count(row.held);
    case "inTransit":
      return count(row.inTransit);
    case "available":
      return count(row.available);
    case "costValue":
      return row.costValue === undefined ? "—" : amount(row.costValue);
    case "saleValue":
      return amount(row.saleValue);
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
  // Đổi lọc, chữ tìm hay số dòng thì về trang đầu.
  const view = [f.warehouseId, stock, q, size].join("|");
  const [at, setAt] = useState({ view, page: 1 });
  const page = at.view === view ? at.page : 1;
  const [allPages, setAllPages] = useState(false);

  const report = usePendingReport(
    "stock",
    { warehouseId: f.warehouseId, stock, q, page: String(page), size },
    access.known,
  );

  const specs = stockColumnsFor(access.can).map((c: StockColumn): TableColumn<Line> => ({
    ...c,
    cell: (row) => cell(c.id, row, catalog),
  }));
  const columns = useReportColumns("bao-cao.ton-kho", specs);

  const table = (d: Data) => {
    const first = (page - 1) * Number(size);
    const total: Line = allPages ? d.total : d.pageTotal;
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
        rows={d.rows.map((r, i): Line => ({ ...r, no: first + i + 1 }))}
        rowKey={(r) => r.variantId}
        summary={[summary]}
        footer={
          <Pager
            from={first + 1}
            to={first + d.rows.length}
            total={d.count}
            size={size}
            onSize={setSize}
            onPrev={
              page === 1
                ? undefined
                : () => {
                    setAt({ view, page: page - 1 });
                  }
            }
            onNext={
              first + d.rows.length >= d.count
                ? undefined
                : () => {
                    setAt({ view, page: page + 1 });
                  }
            }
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
      <ReportBody report={report} noDate emptyTitle="Không có sản phẩm nào khớp bộ lọc" isEmpty={(d) => d.count === 0}>
        {table}
      </ReportBody>
    </ReportFrame>
  );
}
