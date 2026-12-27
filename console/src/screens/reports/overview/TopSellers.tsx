// Sản phẩm bán chạy (plan việc 3). "7 ngày" đếm như bảng Kênh bán: 7 ngày lịch tính cả hôm nay. Kỳ và Top nằm trên địa
// chỉ (?bc=…&top=…). Bấm dòng mở chi tiết sản phẩm khi có quyền xem sản phẩm.
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { PackageOpen } from "lucide-react";
import type { TopSellerRow } from "../../../api";
import { queryKey } from "../../../app/queryClient";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, LoadingLines, Money, Section, formatCount } from "../../../shared/khung";
import { periodText } from "../format";
import { presetPeriod, vnToday } from "../period";
import { BlockSelect, useBlockParam } from "./BlockSelect";
import { loadTopSellers } from "./overviewApi";

type Range = "today" | "7d" | "week" | "14d" | "month" | "30d";

const RANGES: readonly (readonly [Range, string])[] = [
  ["today", "Hôm nay"],
  ["7d", "7 ngày"],
  ["week", "Tuần này"],
  ["14d", "14 ngày"],
  ["month", "Tháng này"],
  ["30d", "30 ngày"],
];
const TOPS = [
  ["10", "Top 10"],
  ["30", "Top 30"],
  ["50", "Top 50"],
] as const;
const LIMITS = { "10": 10, "30": 30, "50": 50 } as const;

const variantText = (r: TopSellerRow) => [r.sku, r.color, r.size].filter(Boolean).join(" · ");
const returnedClass = (n: number) => cn("tabular-nums", n > 0 ? "font-semibold text-st-red-fg" : "text-foreground-mid");

interface RowsProps {
  rows: readonly TopSellerRow[];
  canOpen: boolean;
  /** Thiếu quyền "Báo cáo doanh thu" thì không có cột Doanh thu. */
  revenue: boolean;
}

function Rows({ rows, canOpen, revenue }: RowsProps) {
  const navigate = useNavigate();
  const head = "border-b text-small font-semibold text-foreground-mid";
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow className="bg-muted hover:bg-muted">
          <TableHead className={cn(head, "w-12 pl-4")}>#</TableHead>
          <TableHead className={head}>Tên sản phẩm</TableHead>
          <TableHead className={cn(head, "w-20 text-right")}>SL bán</TableHead>
          <TableHead className={cn(head, "w-20 text-right", !revenue && "w-24 pr-4")}>SL trả</TableHead>
          {revenue && <TableHead className={cn(head, "w-44 pr-4 text-right")}>Doanh thu</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow
            key={r.variantId ?? r.productId}
            className={cn(canOpen && "cursor-pointer")}
            onClick={() => {
              if (canOpen) void navigate(`/san-pham/${r.productId}`);
            }}
          >
            <TableCell className="pl-4 text-foreground-mid tabular-nums">{i + 1}</TableCell>
            <TableCell className="py-2 whitespace-normal">
              {canOpen ? (
                <Link
                  to={`/san-pham/${r.productId}`}
                  className="line-clamp-2 font-semibold hover:underline"
                  onClick={(e) => {
                    // Dòng cũng mở sản phẩm: để cả hai chạy thì phải bấm Quay lại hai lần.
                    e.stopPropagation();
                  }}
                >
                  {r.name}
                </Link>
              ) : (
                <span className="line-clamp-2 font-semibold">{r.name}</span>
              )}
              <span className="block truncate text-xs text-foreground-mid">{variantText(r)}</span>
            </TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{formatCount(r.sums.sold)}</TableCell>
            <TableCell className={cn("text-right", !revenue && "pr-4", returnedClass(r.sums.returned))}>
              {formatCount(r.sums.returned)}
            </TableCell>
            {revenue && (
              <TableCell className="pr-4 text-right">
                <Money value={r.sums.revenue} className="font-semibold" />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneRows({ rows, canOpen, revenue }: RowsProps) {
  return (
    <ul className="divide-y">
      {rows.map((r, i) => {
        const body = (
          <span className="flex gap-3 px-4 py-3">
            <span className="w-5 shrink-0 text-foreground-mid tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-semibold">{r.name}</span>
              <span className="block truncate text-xs text-foreground-mid">{variantText(r)}</span>
              <span className="flex flex-wrap items-baseline gap-x-3 pt-1 text-xs">
                <span className="tabular-nums">Bán {formatCount(r.sums.sold)}</span>
                <span className={returnedClass(r.sums.returned)}>Trả {formatCount(r.sums.returned)}</span>
                {revenue && <Money value={r.sums.revenue} className="ml-auto text-sm font-semibold" />}
              </span>
            </span>
          </span>
        );
        return (
          <li key={r.variantId ?? r.productId}>
            {canOpen ? (
              <Link to={`/san-pham/${r.productId}`} className="block hover:bg-muted">
                {body}
              </Link>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TopSellers({ canOpen, revenue }: { canOpen: boolean; revenue: boolean }) {
  const [range, setRange] = useBlockParam("bc", RANGES, "7d");
  const [top, setTop] = useBlockParam("top", TOPS, "10");
  const { from, to } = presetPeriod(range, vnToday(new Date()));
  const query = { from, to, limit: LIMITS[top] };
  const data = useQuery({
    queryKey: queryKey("reports.overview.top", query),
    queryFn: () => loadTopSellers(query),
  });
  return (
    <Section title="Sản phẩm bán chạy" className="px-0 py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <BlockSelect label="Kỳ của Sản phẩm bán chạy" value={range} options={RANGES} onChange={setRange} />
        <BlockSelect label="Số sản phẩm" value={top} options={TOPS} onChange={setTop} />
        <span className="text-xs text-foreground-mid tabular-nums max-md:w-full">{periodText(from, to)}</span>
      </div>
      {data.isError ? (
        <ErrorBlock error={data.error} what="sản phẩm bán chạy" onRetry={() => void data.refetch()} />
      ) : data.isPending ? (
        <div className="p-4">
          <LoadingLines n={6} />
        </div>
      ) : data.data.length === 0 ? (
        <EmptyBlock icon={PackageOpen} title="Chưa bán được sản phẩm nào trong kỳ" />
      ) : (
        // Theo bề rộng của khối, không theo màn hình: tablet còn menu trái thì bảng cũng bóp tên sản phẩm.
        <div className="@container">
          <div className="@xl:hidden">
            <PhoneRows rows={data.data} canOpen={canOpen} revenue={revenue} />
          </div>
          <div className="hidden @xl:block">
            <Rows rows={data.data} canOpen={canOpen} revenue={revenue} />
          </div>
        </div>
      )}
    </Section>
  );
}
