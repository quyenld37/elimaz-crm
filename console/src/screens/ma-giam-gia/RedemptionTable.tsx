// Các đơn đã dùng một mã. Đơn hủy vẫn nằm trong bảng, ghi rõ đã trả lại lượt.
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Ticket } from "lucide-react";
import { listCouponRedemptions, type CouponRedemption } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Pager,
  Popup,
  PopupBody,
  StatusBadge,
  formatDateTime,
  pageNav,
  pageRange,
  usePerms,
} from "../../shared/khung";
import type { CodeRow } from "./pendingApi";
import { PROGRAM_TOPIC } from "./programData";

export function RedemptionTable({ couponId }: { couponId: string }) {
  const phone = useIsMobile();
  const { can } = usePerms();
  const [size, setSize] = useState("20");
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const query = { limit: Number(size), ...(cursor === undefined ? {} : { cursor }) };
  const q = useQuery({
    queryKey: queryKey(PROGRAM_TOPIC, "redemptions", couponId, query),
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listCouponRedemptions({ path: { couponId }, query })),
  });
  if (q.data === undefined) {
    return q.isError ? (
      <ErrorBlock error={q.error} what="các đơn đã dùng mã" onRetry={() => void q.refetch()} />
    ) : (
      <div className="p-4">
        <LoadingLines n={3} />
      </div>
    );
  }
  const rows = q.data.items;
  if (rows.length === 0) return <EmptyBlock title="Chưa có đơn nào dùng mã này" />;
  // Không được xem đơn thì không lộ mã đơn.
  const code = (r: CouponRedemption) =>
    can("order.read") ? (
      <Link
        to={`/don?ky=all&don=${r.orderId}`}
        className="font-semibold text-primary-strong tabular-nums hover:underline"
      >
        {r.orderCode}
      </Link>
    ) : (
      <span className="text-foreground-mid">Đơn hàng</span>
    );
  const state = (r: CouponRedemption) =>
    r.status === "released" ? (
      <StatusBadge hue="gray">Đã trả lại lượt</StatusBadge>
    ) : (
      <StatusBadge hue="green">Đang tính lượt</StatusBadge>
    );
  return (
    <>
      {phone ? (
        <ul className="divide-y divide-input">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                {code(r)}
                <Money value={r.discount} className="font-semibold" />
              </div>
              <div className="flex items-center justify-between gap-3 text-xs text-foreground-mid tabular-nums">
                {formatDateTime(r.createdAt)}
                {state(r)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Đơn hàng</TableHead>
              <TableHead>Ngày dùng</TableHead>
              <TableHead className="text-right">Tiền giảm</TableHead>
              <TableHead className="pr-4 pl-6">Lượt dùng</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className="border-input">
                <TableCell className="pl-4">{code(r)}</TableCell>
                <TableCell className="tabular-nums">{formatDateTime(r.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Money value={r.discount} />
                </TableCell>
                <TableCell className="pr-4 pl-6">{state(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(cursors.length > 0 || q.data.nextCursor !== undefined) && (
        <Pager
          {...pageRange(cursors.length, size, rows.length)}
          size={size}
          onSize={(v) => {
            setSize(v);
            setCursors([]);
          }}
          {...pageNav(cursors, q.isPlaceholderData ? undefined : q.data.nextCursor, setCursors)}
        />
      )}
    </>
  );
}

/** Các đơn đã dùng một mã trong đợt. */
export function RedemptionPopup({ row, onClose }: { row: CodeRow; onClose: () => void }) {
  return (
    <Popup icon={Ticket} title={row.code} text="Các đơn đã dùng mã này" size="md" onClose={onClose}>
      <PopupBody className="gap-0 p-0">
        <RedemptionTable couponId={row.id} />
      </PopupBody>
    </Popup>
  );
}
