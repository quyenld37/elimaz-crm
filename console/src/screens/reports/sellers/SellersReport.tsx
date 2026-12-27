// Báo cáo Sản phẩm → Bán chạy (plan docs/plan/bao-cao.md việc 4). Số, thứ tự và phân trang là của máy chủ; dòng Tổng
// lấy từ máy chủ, không cộng dòng của trang.
import { useQuery } from "@tanstack/react-query";
import { Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  listCategories,
  type Category,
  type TopSellerRow,
  type TopSellerSums,
  type TopSellersReport,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { formatCount, LockedItems, Thumb, thumbSrc, VariantSearch } from "../../../shared/khung";
import { FilterSelect } from "../FilterSelect";
import { useReportAccess } from "../reportAccess";
import { useSellersReport } from "../reportsApi";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { AmountCell, CountCell, ProductCell } from "../ReportCells";
import { ReportPager, rowsBefore, useReportPage } from "../ReportPager";
import { ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { useReportFilter } from "../useReportFilter";
import { sellerColumnsFor, sellerLater, sellerSort, type SellerColumn } from "./sellerColumns";

/** Một dòng của bảng; dòng Tổng chỉ có sums. */
interface Line extends Partial<Omit<TopSellerRow, "sums">> {
  sums: TopSellerSums;
  /** Thứ hạng trong cả kỳ. */
  no?: number;
}

function cell(id: string, row: Line, linked: boolean) {
  const { sums } = row;
  switch (id) {
    case "no":
      return row.no;
    case "product": {
      // Dòng Tổng.
      if (row.sku === undefined) return "Tổng";
      const to = linked && row.productId !== undefined ? `/san-pham?xem=${row.productId}` : undefined;
      return <ProductCell name={[row.name, row.color, row.size].filter(Boolean).join(", ")} sku={row.sku} to={to} />;
    }
    case "image":
      return row.sku === undefined ? null : <Thumb src={thumbSrc(row.cover)} />;
    case "onHand":
      return sums.onHand === undefined ? "—" : <CountCell value={sums.onHand} />;
    // SL bán đã trừ số trả.
    case "sold":
      return <CountCell value={sums.sold - sums.returned} />;
    case "soldAmount":
      return <AmountCell value={sums.soldAmount} />;
    case "returnedAmount":
      return <AmountCell value={sums.returnedAmount} />;
    case "discount":
      return <AmountCell value={sums.discount} />;
    case "revenue":
      return <AmountCell value={sums.revenue} />;
    case "profit": {
      const value = <AmountCell value={sums.profit ?? 0} />;
      const missing = sums.missingCost ?? 0;
      return missing === 0 ? value : <TwoLine main={value} sub={`${formatCount(missing)} dòng chưa có giá vốn`} />;
    }
    default:
      return null;
  }
}

/** Danh mục đang dùng theo cây, con thụt dưới cha. */
function categoryOptions(rows: readonly Category[]): [string, string][] {
  const under = (parentId: string | undefined): [string, string][] =>
    rows
      .filter((c) => c.parentId === parentId && c.status === "active")
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "vi"))
      .flatMap((c) => [[c.id, `${"\u00a0\u00a0".repeat(c.depth - 1)}${c.name}`], ...under(c.id)]);
  return under(undefined);
}

function CategoryFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const q = useQuery({
    queryKey: queryKey("catalog.changed", "report-categories"),
    queryFn: () => unwrap(listCategories()),
  });
  return (
    <FilterSelect
      label="Danh mục"
      className="w-56"
      value={value}
      options={[["", "Mọi danh mục"], ...categoryOptions(q.data ?? [])]}
      onChange={onChange}
    />
  );
}

/** Gõ mã hoặc tên, chọn một sản phẩm; đang lọc thì ô ghi mã đã chọn và có nút bỏ. */
function ProductFilter({ chosen, onPick }: { chosen: string; onPick: (sku: string, code: string) => void }) {
  return (
    <div className="flex w-64 max-w-full items-center gap-1">
      <div className="min-w-0 flex-1">
        <VariantSearch
          aria-label="Sản phẩm"
          placeholder={chosen === "" ? "Sản phẩm: gõ mã hoặc tên" : chosen}
          onPick={(v) => {
            onPick(v.sku, v.productCode);
          }}
        />
      </div>
      {chosen !== "" && (
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Bỏ lọc sản phẩm"
          onClick={() => {
            onPick("", "");
          }}
        >
          <X />
        </Button>
      )}
    </div>
  );
}

const NOTES = [
  "Tổng bán = số lượng xuất × giá bán.",
  "Tổng trả = số lượng nhập lại × giá bán.",
  "Doanh số = Tổng bán − Tổng trả.",
];
const REVENUE_NOTE = "Doanh thu = Doanh số − chiết khấu.";

function Notes({ revenue }: { revenue: boolean }) {
  const notes = revenue ? [...NOTES, REVENUE_NOTE] : NOTES;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

export function SellersReport() {
  const f = useReportFilter();
  const access = useReportAccess();
  const parent = f.sp.get("cha") === "1";
  const category = f.sp.get("dm") ?? "";
  const sku = f.sp.get("sp") ?? "";
  const productCode = f.sp.get("ma") ?? "";
  const sort = sellerSort(f.sp.get("sx"), f.sp.get("chieu"), access.can);
  const catalog = access.can("catalog.read");

  const p = useReportPage([f.period.from, f.period.to, f.warehouseId, parent, category, sku, sort.by, sort.dir], "20");

  const report = useSellersReport(
    {
      from: f.period.from,
      to: f.period.to,
      warehouseId: f.warehouseId,
      parent,
      categoryId: category,
      // Gộp theo sản phẩm cha thì lọc cả mẫu của mã đã chọn.
      q: parent ? productCode : sku,
      sort: sort.by,
      dir: sort.dir,
      limit: Number(p.size),
      offset: rowsBefore(p),
    },
    f.bad === null && access.known,
  );

  const specs = sellerColumnsFor(access.can).map((c: SellerColumn): TableColumn<Line> => ({
    ...c,
    cell: (row) => cell(c.id, row, catalog),
  }));
  const columns = useReportColumns("bao-cao.ban-chay", specs);

  const table = (d: TopSellersReport) => {
    const first = rowsBefore(p);
    const total: Line = { sums: d.total };
    const summary: SummaryRow = { key: "total", cells: {} };
    for (const s of specs) summary.cells[s.id] = s.cell(total);
    return (
      <>
        <ReportTable
          c={columns}
          specs={specs}
          rows={d.rows.map((r, i): Line => ({ ...r, no: first + i + 1 }))}
          rowKey={(r) => r.variantId ?? r.productId ?? ""}
          summary={[summary]}
          sort={{
            by: sort.by,
            dir: sort.dir,
            onSort: (id) => {
              // Bấm cột đang sắp thì đảo chiều, cột khác thì giảm dần.
              const up = id === sort.by && sort.dir === "desc";
              f.setParams({ sx: id === "sold" ? "" : id, chieu: up ? "tang" : "" });
            },
          }}
          footer={<ReportPager p={p} shown={d.rows.length} total={d.count} />}
        />
        <Notes revenue={access.can("report.revenue.read")} />
      </>
    );
  };

  return (
    <ReportFrame
      title="Sản phẩm bán chạy"
      columns={columns}
      laterColumns={sellerLater(access.can)}
      top={
        <Tabs value="filter">
          <div className="no-scrollbar overflow-x-auto border-b">
            <TabsList variant="line" aria-label="Cách lọc" className="h-11 min-w-max justify-start">
              <TabsTrigger value="filter" className="flex-none px-3 after:bg-primary data-active:text-primary-strong">
                Bộ lọc
              </TabsTrigger>
              <TabsTrigger value="saved" disabled className="flex-none gap-1.5 px-3">
                Báo cáo đã lưu <Lock aria-label="Đang khóa" className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
      }
      filters={
        <>
          <LockedItems items={["Kiểu xuất kho"]} />
          {catalog && (
            <>
              <ProductFilter
                chosen={sku === "" ? "" : parent ? productCode : sku}
                onPick={(sp, ma) => {
                  f.setParams({ sp, ma });
                }}
              />
              <CategoryFilter
                value={category}
                onChange={(v) => {
                  f.setParam("dm", v);
                }}
              />
            </>
          )}
          <Label className="min-h-9 gap-2 font-normal">
            <Checkbox
              checked={parent}
              onCheckedChange={(v) => {
                f.setParam("cha", v === true ? "1" : "");
              }}
            />
            Sản phẩm cha
          </Label>
        </>
      }
    >
      <ReportBody report={report} isEmpty={(d) => d.count === 0}>
        {table}
      </ReportBody>
    </ReportFrame>
  );
}
