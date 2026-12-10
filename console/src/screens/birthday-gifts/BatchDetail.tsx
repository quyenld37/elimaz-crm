// Chi tiết một đợt mã quà sinh nhật (kế hoạch M5 Task 209, mockup trạng thái D): mức giảm, số đã tặng, đã dùng, hết
// hạn chưa dùng (getCouponBatch), từng mã với trạng thái và hạn dùng (listCoupons?batchId, tải thêm). Mã hiện đầy đủ
// cho người có promotion.read (A9). Cột "Gắn với số" là SĐT đã che của máy chủ; mã đã dùng ghi mã đơn, mở được đơn
// (Task 487).
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listCoupons, type CouponPage } from "../../api";
import { unwrap } from "../../app/errors";
import { useBatch } from "../ma-giam-gia/couponData";
import { discountText } from "../ma-giam-gia/couponRules";
import { DataTable, StatusChip } from "../../ui";
import { formatMoney } from "../products/productRules";
import { ErrorBox } from "./BirthdayParts";
import { birthdayKey } from "./birthdayData";
import { codeState, lastDay } from "./birthdayRules";

const PAGE = 50;

export function BatchDetail({ id }: { id: string }) {
  const batch = useBatch(id);
  const codes = useInfiniteQuery({
    queryKey: birthdayKey("codes", id),
    initialPageParam: "",
    getNextPageParam: (last: CouponPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listCoupons({ query: { batchId: id, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = codes.data?.pages.flatMap((p) => p.items) ?? [];
  const [now] = useState(() => Date.now());
  const b = batch.data;

  return (
    <div className="stack" data-testid="bg-batch">
      {batch.isError && <ErrorBox error={batch.error} />}
      {b !== undefined && (
        <div className="stack-sm">
          <h2>{`${b.name} · ${String(b.quantity)} mã`}</h2>
          <p className="small muted">
            {`Giảm ${discountText(b.template)} · đơn từ ${formatMoney(b.template.minSubtotal ?? 0)} · mỗi mã dùng 1 lần, chỉ cho đơn giao tới số đã gắn`}
          </p>
          <p className="small">
            {`Đã tặng ${String(b.givenCount ?? 0)} · đã dùng ${String(b.usedCount ?? 0)} · hết hạn chưa dùng ${String(b.expiredCount ?? 0)}`}
          </p>
        </div>
      )}
      {codes.isError && <ErrorBox error={codes.error} />}
      {rows.length > 0 && (
        <>
          <DataTable
            caption="Mã của đợt"
            more={{
              shown: rows.length,
              hasMore: codes.hasNextPage,
              noun: "mã",
              onMore: () => void codes.fetchNextPage(),
              loading: codes.isFetchingNextPage,
            }}
            rows={rows}
            rowKey={(c) => c.id}
            rowClass={(c) => (codeState(c, now).muted === true ? "is-muted" : undefined)}
            columns={[
              { key: "code", header: "Mã", cell: (c) => <span className="code">{c.code}</span> },
              {
                key: "phone",
                header: "Gắn với số",
                cell: (c) => c.boundPhoneMasked ?? <span className="muted">—</span>,
              },
              {
                key: "state",
                header: "Trạng thái",
                cell: (c) => {
                  const st = codeState(c, now);
                  return (
                    <StatusChip tone={st.tone}>
                      {st.label}
                      {c.usedOrderId !== undefined && c.usedOrderCode !== undefined && (
                        <>
                          {" · "}
                          <Link className="cell-a" to={`/don/${c.usedOrderId}`}>
                            {c.usedOrderCode}
                          </Link>
                        </>
                      )}
                    </StatusChip>
                  );
                },
              },
              { key: "to", header: "Hạn dùng", cell: (c) => lastDay(c.validTo) },
            ]}
          />
        </>
      )}
    </div>
  );
}
