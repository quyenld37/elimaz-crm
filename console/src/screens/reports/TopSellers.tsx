// Khối "Bán chạy hôm nay" của Tổng quan (Task 591; mockup ux-2911/man-chinh.html mục 2): năm mẫu bán nhiều nhất của ngày
// đang xem, có ảnh, số đã bán, doanh số và số còn bán được (đỏ khi ≤ 2 hay âm), kèm cột Size còn bán được (chip theo size).
// Còn bán được tính ở kho đầu tiên đang hoạt động mà người xem đọc được (QĐ-591-b); không có quyền đọc kho thì không
// có cột này. Size lấy từ listProducts cùng kho, ghép theo mã mẫu.
import { useQuery } from "@tanstack/react-query";
import {
  getSalesBestSellers,
  listProducts,
  listWarehouses,
  type ProductListItem,
  type SalesBestSellerRow,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { DataTable, EmptyState, ErrorState, LoadingState, ProductThumb, type DataColumn } from "../../ui";
import { coverPicture, warehouseOptions } from "../products/productRules";
import { count, dayLabel, vnd } from "./format";
import { addDays } from "./period";

export const TOP_LIMIT = 5;
/** Cùng nhịp tự tải lại 60 giây của Tổng quan (REFRESH_MS), để khối này không cũ hơn các ô số bên cạnh. */
export const TOP_REFRESH_MS = 60_000;
export const SIZE_LIMIT = 200;
/** Còn bán được từ mức này trở xuống (kể cả âm) thì báo đỏ. */
export const LOW_STOCK = 2;

/** Tiêu đề theo ngày đang xem. */
export function topTitle(day: string, today: string): string {
  if (day === today) return "Bán chạy hôm nay";
  if (day === addDays(today, -1)) return "Bán chạy hôm qua";
  return `Bán chạy ngày ${dayLabel(day)}`;
}

const minus = (n: number) => (n < 0 ? `−${count(-n)}` : count(n));

/** Ô size (mockup man-chinh mục 6): mỗi size một chip có số; hết (≤ 0) gạch ngang, sắp hết (≤ LOW_STOCK) viền đỏ. */
function SizeChips({ p }: { p: ProductListItem | undefined }) {
  const s = p?.sizes ?? [];
  if (s.length === 0) return <span className="muted">—</span>;
  return (
    <span className="top-sizes">
      {s.map((x) => (
        <span
          key={x.size}
          className={x.available <= 0 ? "top-size is-out" : x.available <= LOW_STOCK ? "top-size is-low" : "top-size"}
        >
          {`${x.size} ${minus(x.available)}`}
        </span>
      ))}
    </span>
  );
}

interface Props {
  day: string;
  today: string;
  /** Có inventory.read: thêm cột "Còn bán được" và size. */
  canStock: boolean;
}

export function TopSellers({ day, today, canStock }: Props) {
  const title = topTitle(day, today);
  const whs = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: canStock,
  });
  const warehouseId = warehouseOptions(whs.data ?? []).at(0)?.id;
  // Chờ danh sách kho xong (hay lỗi) rồi mới gọi bán chạy: một lần gọi, không gọi lần không kho rồi lần có kho.
  const settled = !canStock || !whs.isPending;
  const best = useQuery({
    queryKey: queryKey("report.top_sellers", day, warehouseId ?? ""),
    queryFn: () =>
      unwrap(
        getSalesBestSellers({
          query: {
            from: day,
            to: day,
            level: "product",
            limit: TOP_LIMIT,
            ...(warehouseId === undefined ? {} : { warehouseId }),
          },
        }),
      ),
    enabled: settled,
    refetchInterval: TOP_REFRESH_MS,
  });
  const sizes = useQuery({
    queryKey: queryKey("report.top_sizes", warehouseId ?? ""),
    queryFn: () => unwrap(listProducts({ query: { warehouseId: warehouseId ?? "", limit: SIZE_LIMIT } })),
    enabled: warehouseId !== undefined && best.isSuccess,
    refetchInterval: TOP_REFRESH_MS,
  });
  const byId = new Map((sizes.data?.items ?? []).map((p) => [p.id, p]));
  const report = best.data?.status === "ready" ? best.data : null;
  const showStock = warehouseId !== undefined;

  const cols: DataColumn<SalesBestSellerRow>[] = [
    {
      key: "name",
      header: title,
      cell: (r) => <Product r={r} />,
    },
    { key: "qty", header: "Đã bán", align: "right", cell: (r) => count(r.quantity) },
    {
      key: "goods",
      header: "Doanh số",
      align: "right",
      cell: (r) => <span className="money">{vnd(r.goodsAmount)}</span>,
    },
    ...(showStock
      ? [
          {
            key: "sizes",
            header: "Size còn bán được",
            cell: (r: SalesBestSellerRow) => <SizeChips p={byId.get(r.productId)} />,
          },
          {
            key: "available",
            header: "Còn bán được",
            align: "right" as const,
            cell: (r: SalesBestSellerRow) =>
              r.available === undefined ? (
                "—"
              ) : (
                <span className={r.available <= LOW_STOCK ? "avail is-low" : "avail"}>{minus(r.available)}</span>
              ),
          },
        ]
      : []),
  ];

  return (
    <section className="stack-sm" aria-label={title}>
      {(best.isPending || !settled) && (
        <LoadingState active label={`Đang tải ${title.toLowerCase()}`} kind="lines" rows={3} />
      )}
      {best.isError && (
        <ErrorState
          error={best.error}
          title="Không tải được bán chạy"
          onRetry={() => {
            void best.refetch();
          }}
        />
      )}
      {best.isSuccess && report === null && (
        <EmptyState title="Báo cáo nặng, chưa xem được bán chạy" text="Xem ở trang Báo cáo, mục Bán chạy." />
      )}
      {report !== null && report.rows.length === 0 && (
        <EmptyState title={day === today ? "Chưa bán sản phẩm nào hôm nay" : "Chưa bán sản phẩm nào trong ngày này"} />
      )}
      {report !== null && report.rows.length > 0 && (
        <DataTable<SalesBestSellerRow> caption={title} columns={cols} rows={report.rows} rowKey={(r) => r.productId} />
      )}
    </section>
  );
}

function Product({ r }: { r: SalesBestSellerRow }) {
  const pic = coverPicture(r.cover);
  return (
    <span className="top-product">
      <ProductThumb {...(pic.kind === "ready" ? { src: pic.src } : {})} alt={r.name} />
      <span className="top-name">
        <span className="nm is-wide" title={r.name}>
          {r.name}
        </span>
      </span>
    </span>
  );
}
