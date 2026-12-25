// Báo cáo Sản phẩm → Bán chạy (plan docs/plan/bao-cao.md việc 4). Số, thứ tự và phân trang là của máy chủ; dòng Tổng
// lấy từ máy chủ, không cộng dòng của trang.
import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Lock, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listCategories, searchVariants, type Category } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { formatCount, LockedItems, Money, Pager, Suggest, Thumb, useDebounced } from "../../../shared/khung";
import { FilterSelect } from "../FilterSelect";
import { usePendingReport, type SellerRow, type SellersReport as Data } from "../pendingApi";
import { useReportAccess } from "../reportAccess";
import { ReportBody, ReportFrame } from "../ReportFrame";
import { ReportTable, TwoLine, useReportColumns, type SummaryRow, type TableColumn } from "../ReportTable";
import { useReportFilter } from "../useReportFilter";
import { sellerColumnsFor, sellerLater, sellerSort, type SellerColumn } from "./sellerColumns";

interface Line extends SellerRow {
  /** Thứ hạng trong cả kỳ; dòng Tổng không có. */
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
      // Dòng Tổng.
      if (row.sku === undefined) return row.name;
      const name = <span className="line-clamp-3 font-semibold break-words">{row.name}</span>;
      return (
        <span className="flex flex-col">
          {linked && row.productId !== undefined ? (
            <Link to={`/san-pham?xem=${row.productId}`} className="text-primary-strong hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
          <span className="text-xs text-foreground-mid tabular-nums">{row.sku}</span>
        </span>
      );
    }
    case "image":
      return row.sku === undefined ? null : <Thumb src={row.thumbnail} />;
    case "onHand":
      return row.onHand === undefined ? "—" : count(row.onHand);
    // SL bán đã trừ số trả.
    case "sold":
      return count(row.sold - row.returned);
    case "soldAmount":
      return amount(row.soldAmount);
    case "returnedAmount":
      return amount(row.returnedAmount);
    case "discount":
      return amount(row.discount);
    case "revenue":
      return amount(row.revenue);
    case "profit": {
      const value = amount(row.profit ?? 0);
      const missing = row.missingCost ?? 0;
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
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const hits = useQuery({
    queryKey: queryKey("catalog.changed", "variant-search", q, 10),
    enabled: q !== "",
    queryFn: () => unwrap(searchVariants({ query: { q, limit: 10 } })),
  });
  return (
    <div className="flex w-64 max-w-full items-center gap-1">
      <div className="min-w-0 flex-1">
        <Suggest
          aria-label="Sản phẩm"
          look="search"
          placeholder={chosen === "" ? "Sản phẩm: gõ mã hoặc tên" : chosen}
          value={text}
          onValue={setText}
          items={q === "" || hits.isError ? undefined : hits.data}
          loading={q !== "" && hits.isFetching}
          empty={hits.isError ? "Chưa tìm được sản phẩm. Thử lại sau." : `Không có sản phẩm nào khớp "${q}".`}
          itemKey={(v) => v.variantId}
          render={(v) => (
            <span className="min-w-0">
              <span className="line-clamp-2">
                {[v.productName, v.color, v.size].filter((x) => x !== "").join(" - ")}
              </span>
              <span className="block text-xs text-muted-foreground">{v.sku}</span>
            </span>
          )}
          onPick={(v) => {
            setText("");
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

function Notes() {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
      <li>Tổng bán = số lượng xuất × giá bán.</li>
      <li>Tổng trả = số lượng nhập lại × giá bán.</li>
      <li>Doanh số = Tổng bán − Tổng trả.</li>
      <li>Doanh thu = Doanh số − chiết khấu.</li>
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

  const [size, setSize] = useState("20");
  // Đổi lọc, sắp xếp hay số dòng thì về trang đầu.
  const view = [f.period.from, f.period.to, f.warehouseId, parent, category, sku, sort.by, sort.dir, size].join("|");
  const [at, setAt] = useState({ view, page: 1 });
  const page = at.view === view ? at.page : 1;

  const report = usePendingReport(
    "sellers",
    {
      from: f.period.from,
      to: f.period.to,
      warehouseId: f.warehouseId,
      parent: parent ? "1" : "",
      categoryId: category,
      // Gộp theo sản phẩm cha thì lọc cả mẫu của mã đã chọn.
      q: parent ? productCode : sku,
      sort: sort.by,
      dir: sort.dir,
      page: String(page),
      size,
    },
    f.bad === null && access.known,
  );

  const specs = sellerColumnsFor(access.can).map((c: SellerColumn): TableColumn<Line> => ({
    ...c,
    cell: (row) => cell(c.id, row, catalog),
  }));
  const columns = useReportColumns("bao-cao.ban-chay", specs);

  const table = (d: Data) => {
    const first = (page - 1) * Number(size);
    const total: Line = { ...d.total, name: "Tổng" };
    const summary: SummaryRow = { key: "total", cells: {} };
    for (const s of specs) summary.cells[s.id] = s.cell(total);
    return (
      <>
        <ReportTable
          c={columns}
          specs={specs}
          rows={d.rows.map((r, i): Line => ({ ...r, no: first + i + 1 }))}
          rowKey={(r) => r.key}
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
        <Notes />
      </>
    );
  };

  return (
    <ReportFrame
      title="Sản phẩm bán chạy"
      columns={columns}
      laterColumns={sellerLater}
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
