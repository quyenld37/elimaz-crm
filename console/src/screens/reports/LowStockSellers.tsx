// Khối "Sắp hết, đang bán chạy" của Tổng quan (Task 700, mockup ux-1612/src/tong-quan.html): mã hàng (SKU) bán trong 7
// ngày tới hôm nay mà đủ bán dưới COVER_DANGER ngày (còn ÷ tốc độ bán 7 ngày, cover.ts), ít ngày nhất trước, tối đa năm
// dòng. Ghép ở màn từ API có sẵn (getSalesBestSellers mức SKU kèm available của kho đang hoạt động đầu tiên mà người xem
// đọc được, như Task 591); không có quyền đọc kho thì không có khối này.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { getSalesBestSellers, listWarehouses, type SalesBestSellerRow } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { EmptyState, ErrorState, LoadingState, StatusChip, Card, Tip } from "../../ui";
import { warehouseOptions } from "../products/productRules";
import { COVER_DANGER, coverDays } from "./cover";
import { count } from "./format";
import { addDays } from "./period";

export const LOW_DAYS = 7;
/** Số mã bán chạy đọc để tìm mã sắp hết (bán nhiều nhất trước). */
export const LOW_SCAN = 50;
export const LOW_SHOW = 5;
export const LOW_REFRESH_MS = 60_000;

interface Low {
  r: SalesBestSellerRow;
  available: number;
  days: number;
}

/** Các mã đủ bán dưới COVER_DANGER ngày, ít ngày nhất trước (cùng số ngày: bán nhiều hơn trước), tối đa LOW_SHOW. */
export function lowRows(rows: readonly SalesBestSellerRow[]): Low[] {
  const out: Low[] = [];
  for (const r of rows) {
    if (r.available === undefined) continue;
    const days = coverDays(r.available, r.quantity, LOW_DAYS);
    if (days < COVER_DANGER) out.push({ r, available: r.available, days });
  }
  return out.sort((a, b) => a.days - b.days || b.r.quantity - a.r.quantity).slice(0, LOW_SHOW);
}

function chip(available: number) {
  if (available < 0) return <StatusChip tone="danger">{`thiếu ${count(-available)}`}</StatusChip>;
  if (available === 0) return <StatusChip tone="danger">hết</StatusChip>;
  return <StatusChip tone="attention">{`còn ${count(available)}`}</StatusChip>;
}

const variantName = (r: SalesBestSellerRow) =>
  [r.name, r.color, r.size].filter((x) => x !== undefined && x !== "").join(" · ");

export function LowStockSellers({ today }: { today: string }) {
  const whs = useQuery({ queryKey: queryKey("inventory.warehouses"), queryFn: () => unwrap(listWarehouses()) });
  const warehouseId = warehouseOptions(whs.data ?? []).at(0)?.id;
  const from = addDays(today, -(LOW_DAYS - 1));
  const best = useQuery({
    queryKey: queryKey("report.low_sellers", today, warehouseId ?? ""),
    queryFn: () =>
      unwrap(
        getSalesBestSellers({
          query: { from, to: today, level: "sku", limit: LOW_SCAN, warehouseId: warehouseId ?? "" },
        }),
      ),
    enabled: warehouseId !== undefined,
    refetchInterval: LOW_REFRESH_MS,
  });
  const report = best.data?.status === "ready" ? best.data : null;
  const rows = report === null ? [] : lowRows(report.rows);
  const title = "Sắp hết, đang bán chạy";
  const noWarehouse = whs.isSuccess && warehouseId === undefined;

  return (
    <Card as="section" className="stack-sm dash-card" aria-label={title}>
      <div className="row-between">
        <h3>{title}</h3>
        <Link to="/kho/ton">Tồn kho</Link>
      </div>
      {(whs.isPending || (warehouseId !== undefined && best.isPending)) && (
        <LoadingState active label="Đang tải mẫu sắp hết" kind="lines" rows={3} />
      )}
      {(whs.isError || best.isError) && (
        <ErrorState
          error={whs.error ?? best.error}
          title="Không tải được mẫu sắp hết"
          onRetry={() => {
            void (whs.isError ? whs.refetch() : best.refetch());
          }}
        />
      )}
      {noWarehouse && <EmptyState title="Chưa có kho đang hoạt động" />}
      {best.isSuccess && report === null && (
        <EmptyState title="Báo cáo nặng, chưa xem được" text="Xem ở trang Báo cáo, mục Bán chạy." />
      )}
      {report !== null && rows.length === 0 && (
        <EmptyState title="Không có mẫu bán chạy sắp hết" text={`Mẫu bán trong ${String(LOW_DAYS)} ngày còn đủ bán.`} />
      )}
      {rows.length > 0 && (
        <ul className="dash-list" aria-label={title}>
          {rows.map((x) => (
            <li key={x.r.variantId ?? x.r.productId}>
              <span className="dash-nm">
                <Tip text={variantName(x.r)}>
                  <span className="nm">{variantName(x.r)}</span>
                </Tip>
                <span className="xs muted">{`bán ${count(x.r.quantity)} cái / ${String(LOW_DAYS)} ngày`}</span>
              </span>
              {chip(x.available)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
