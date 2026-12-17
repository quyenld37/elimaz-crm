// Khối "Bán chạy hôm nay" của Tổng quan (Task 591; Task 700 theo mockup ux-1612/src/tong-quan.html): thẻ danh sách năm
// mẫu bán nhiều nhất của ngày đang xem, mỗi dòng hạng, ảnh, tên, số cái đã bán và doanh số; liên kết "Xem báo cáo" mở
// Báo cáo bán chạy. Số còn bán được chuyển sang khối "Sắp hết, đang bán chạy" (LowStockSellers).
import { useQuery } from "@tanstack/react-query";
import { getSalesBestSellers, type SalesBestSellerRow } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Link } from "react-router";
import { EmptyState, ErrorState, LoadingState, ProductThumb, Card, Tip } from "../../ui";
import { coverPicture } from "../products/productRules";
import { shortMoney } from "./HourChart";
import { count, dayLabel, vnd } from "./format";
import { addDays } from "./period";

export const TOP_LIMIT = 5;
/** Cùng nhịp tự tải lại 60 giây của Tổng quan (REFRESH_MS), để khối này không cũ hơn các ô số bên cạnh. */
export const TOP_REFRESH_MS = 60_000;

/** Tiêu đề theo ngày đang xem. */
export function topTitle(day: string, today: string): string {
  if (day === today) return "Bán chạy hôm nay";
  if (day === addDays(today, -1)) return "Bán chạy hôm qua";
  return `Bán chạy ngày ${dayLabel(day)}`;
}

interface Props {
  day: string;
  today: string;
}

export function TopSellers({ day, today }: Props) {
  const title = topTitle(day, today);
  const best = useQuery({
    queryKey: queryKey("report.top_sellers", day),
    queryFn: () => unwrap(getSalesBestSellers({ query: { from: day, to: day, level: "product", limit: TOP_LIMIT } })),
    refetchInterval: TOP_REFRESH_MS,
  });
  const report = best.data?.status === "ready" ? best.data : null;
  const href = `/bao-cao/ban-chay?ky=custom&tu=${day}&den=${day}&xem=product`;

  return (
    <Card as="section" className="stack-sm dash-card" aria-label={title}>
      <div className="row-between">
        <h3>{title}</h3>
        <Link to={href}>Xem báo cáo</Link>
      </div>
      {best.isPending && <LoadingState active label={`Đang tải ${title.toLowerCase()}`} kind="lines" rows={3} />}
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
        <ol className="dash-list" aria-label={title}>
          {report.rows.map((r, i) => (
            <TopRow key={r.productId} r={r} rank={i + 1} />
          ))}
        </ol>
      )}
    </Card>
  );
}

function TopRow({ r, rank }: { r: SalesBestSellerRow; rank: number }) {
  const pic = coverPicture(r.cover);
  return (
    <li>
      <span className={rank === 1 ? "dash-rank is-first" : "dash-rank"} aria-hidden="true">
        {rank}
      </span>
      <ProductThumb {...(pic.kind === "ready" ? { src: pic.src } : {})} alt={r.name} />
      <span className="dash-nm">
        <Tip text={r.name}>
          <span className="nm">{r.name}</span>
        </Tip>
        <span className="xs muted">{`${count(r.quantity)} cái`}</span>
      </span>
      <Tip text={vnd(r.goodsAmount)}>
        <span className="num dash-amt">{shortMoney(r.goodsAmount)}</span>
      </Tip>
    </li>
  );
}
