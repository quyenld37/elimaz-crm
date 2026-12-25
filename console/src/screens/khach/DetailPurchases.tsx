// Tab Lịch sử mua hàng như Nhanh: từng món đã mua (đơn Thành công) và đã trả, mới nhất trước. Bấm mã mở đơn.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ShoppingBag } from "lucide-react";
import { listCustomerPurchases, type Customer, type CustomerPurchase } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { orderLink } from "../../shared/newOrder";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Money,
  Pager,
  PickField,
  RANGES,
  RANGE_TEXT,
  SIZES,
  StatusBadge,
  formatCount,
  formatDate,
  pageNav,
  rangeQuery,
  vnMidnight,
} from "../../shared/khung";
import { patchParams } from "./detailParams";

const TYPES = [
  { id: "all", name: "Mua và trả" },
  { id: "sale", name: "Mua hàng" },
  { id: "return", name: "Trả hàng" },
] as const;
const RANGE_OPTIONS = RANGES.map((id) => ({ id, name: RANGE_TEXT[id] }));

export function DetailPurchases({ c }: { c: Customer }) {
  const [sp, setSp] = useSearchParams();
  const phone = useIsMobile();
  const range = RANGES.find((r) => r === sp.get("ky")) ?? "all";
  const type = TYPES.find((t) => t.id === sp.get("loai"))?.id ?? "all";
  const today = vnMidnight(useNow(), 0);
  const [size, setSize] = useState<string>("50");
  const { createdFrom: from, createdTo: to } = rangeQuery(range, today);
  const filter = {
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(type === "all" ? {} : { type }),
    limit: Number(size),
  };
  // Con trỏ trang thuộc về một bộ lọc: đổi bộ lọc là về trang đầu.
  const filterKey = JSON.stringify(filter);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = { ...filter, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey("order.changed", "customer-purchases", c.id, query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listCustomerPurchases({ path: { id: c.id }, query })),
  });
  // Sang trang thì về đầu bảng, như danh sách khách; lần mở đầu thì để yên.
  const top = useRef<HTMLDivElement>(null);
  const page = cursors.length;
  const seen = useRef(page);
  useEffect(() => {
    if (seen.current === page) return;
    seen.current = page;
    top.current?.scrollIntoView({ block: "start" });
  }, [page]);
  const rows = list.data?.items ?? [];
  const start = cursors.length * Number(size);
  const filtered = range !== "all" || type !== "all";
  const set = (patch: Record<string, string>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };
  return (
    <Card ref={top} className="gap-0 py-0">
      <div className="flex flex-wrap items-end gap-3 p-3">
        <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
          <PickField
            label="Thời gian"
            empty="Mọi ngày"
            value={range}
            options={RANGE_OPTIONS}
            disabled={false}
            onChange={(v) => {
              set({ ky: v === "all" ? "" : v });
            }}
          />
        </div>
        <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
          <PickField
            label="Loại"
            empty="Mua và trả"
            value={type}
            options={TYPES}
            disabled={false}
            onChange={(v) => {
              set({ loai: v === "all" ? "" : v });
            }}
          />
        </div>
        <div className="pb-1">
          <LockedItems items={["Kiểu", "Tiền TĐ", "Ghi chú", "Xuất dữ liệu"]} />
        </div>
      </div>
      <div className="border-t">
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="lịch sử mua hàng" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <div className="p-4">
            <LoadingLines n={6} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyBlock
            icon={ShoppingBag}
            title={filtered ? "Không có dòng nào theo bộ lọc" : "Khách chưa mua hàng"}
            {...(filtered
              ? {
                  action: (
                    <Button
                      variant="outline"
                      onClick={() => {
                        set({ ky: "", loai: "" });
                      }}
                    >
                      Xóa lọc
                    </Button>
                  ),
                }
              : { text: "Đơn giao thành công và hàng trả sẽ hiện ở đây." })}
          />
        ) : (
          <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
            {phone ? <Lines rows={rows} /> : <LineTable rows={rows} name={c.fullName} />}
          </div>
        )}
      </div>
      {rows.length > 0 && (
        <Pager
          from={start + 1}
          to={start + rows.length}
          total={list.data?.total}
          size={size}
          onSize={(v) => {
            setSize(SIZES.find((s) => s === v) ?? "50");
          }}
          {...pageNav(cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, (next) => {
            setAt({ key: filterKey, cursors: next });
          })}
        />
      )}
    </Card>
  );
}

const keyOf = (r: CustomerPurchase, i: number) => `${r.type}-${r.code}-${r.variantId}-${String(i)}`;

function Code({ r }: { r: CustomerPurchase }) {
  return (
    <>
      <Link
        {...orderLink(r.orderId)}
        className="font-semibold text-primary-strong tabular-nums hover:underline max-md:py-1"
      >
        {r.code}
      </Link>
      <div className="text-xs text-foreground-mid tabular-nums">
        {formatDate(r.at)}
        {/* Máy tính bảng: mã đơn gốc xuống dòng để cột Tổng tiền không bị đẩy ra ngoài. */}
        {r.type === "return" && (
          <>
            <span className="md:max-lg:hidden"> · </span>
            <span className="md:max-lg:block">đơn {r.orderCode}</span>
          </>
        )}
      </div>
    </>
  );
}

const Kind = ({ r }: { r: CustomerPurchase }) =>
  r.type === "return" ? <StatusBadge hue="red">Trả hàng</StatusBadge> : <StatusBadge hue="green">Mua hàng</StatusBadge>;

function Product({ r }: { r: CustomerPurchase }) {
  return (
    <>
      <div className="line-clamp-3">{[r.productName, r.color, r.size].filter((x) => x !== "").join(" - ")}</div>
      <div className="text-xs break-all text-foreground-mid">{r.sku}</div>
    </>
  );
}

const Total = ({ r }: { r: CustomerPurchase }) => (
  <Money value={r.total} className={cn("font-semibold", r.total < 0 && "text-st-red-fg")} />
);

const Discount = ({ r }: { r: CustomerPurchase }) =>
  r.discount === undefined || r.discount === 0 ? (
    <span className="text-foreground-mid">–</span>
  ) : (
    <Money value={r.discount} />
  );

const HEAD = "text-small font-semibold text-foreground-mid";

function LineTable({ rows, name }: { rows: readonly CustomerPurchase[]; name: string }) {
  return (
    <Table>
      <TableHeader className="bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(HEAD, "pl-4")}>ID và ngày</TableHead>
          <TableHead className={HEAD}>Loại</TableHead>
          <TableHead className={cn(HEAD, "max-xl:hidden")}>Khách hàng</TableHead>
          <TableHead className={HEAD}>Sản phẩm</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Giá</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>SL</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Chiết khấu</TableHead>
          <TableHead className={cn(HEAD, "pr-4 text-right")}>Tổng tiền</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={keyOf(r, i)}>
            <TableCell className="py-3 pl-4">
              <Code r={r} />
            </TableCell>
            <TableCell>
              <Kind r={r} />
            </TableCell>
            <TableCell className="max-w-40 truncate max-xl:hidden">{name}</TableCell>
            <TableCell className="w-full whitespace-normal lg:min-w-56">
              <Product r={r} />
            </TableCell>
            <TableCell className="text-right">
              <Money value={r.unitPrice} />
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(r.quantity)}</TableCell>
            <TableCell className="text-right">
              <Discount r={r} />
            </TableCell>
            <TableCell className="pr-4 text-right">
              <Total r={r} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Lines({ rows }: { rows: readonly CustomerPurchase[] }) {
  return (
    <ul className="divide-y divide-input">
      {rows.map((r, i) => (
        <li key={keyOf(r, i)} className="flex flex-col gap-1.5 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Code r={r} />
            </div>
            <Kind r={r} />
          </div>
          <Product r={r} />
          <div className="flex items-end justify-between gap-3">
            <div className="text-xs text-foreground-mid tabular-nums">
              SL {formatCount(r.quantity)} × <Money value={r.unitPrice} />
              {r.discount !== undefined && r.discount > 0 && (
                <>
                  {" · giảm "}
                  <Money value={r.discount} />
                </>
              )}
            </div>
            <Total r={r} />
          </div>
        </li>
      ))}
    </ul>
  );
}
