// Danh sách kiện hàng hoàn của đơn cũ đã nhập, theo ngày (Task 273; mockup docs/mockups/m7/hang-hoan-don-cu.html,
// trạng thái C; HV11). Mặc định 7 ngày gần nhất (giờ Việt Nam); còn trang sau thì không coi là hết. Task 641 (S15): nằm ở
// cột phải của màn, luôn thấy khi đang nhập.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { listLegacyReturns, listWarehouses, type LegacyReturn } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import { fmtInt } from "../../imports/importRules";
import { Button, DateField, EmptyState, ErrorState, LoadingState } from "../../../ui";
import { dayTitle, formatVnDate, groupByDay, returnCounts, vnToday } from "./legacyRules";

const PAGE = 100;

export function LegacyReturnList(props: { focus: { day: string; id: string } | null; refreshKey: number }) {
  const { focus, refreshKey } = props;
  const [from, setFrom] = useState(() => vnToday(6));
  const [to, setTo] = useState(() => vnToday());
  const warehouses = useQuery({ queryKey: queryKey("inventory.warehouses"), queryFn: () => unwrap(listWarehouses()) });

  const list = useInfiniteQuery({
    queryKey: queryKey("inventory.legacy_returns", from, to, refreshKey),
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listLegacyReturns({ query: { from, to, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) } }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  });

  // "Xem lần nhập cũ" của lỗi trùng: đổi khoảng ngày về đúng ngày đó (chỉnh state ngay lúc vẽ, không qua effect) rồi
  // cuộn tới kiện khi danh sách đã tải.
  const [seenFocus, setSeenFocus] = useState(focus);
  if (focus !== seenFocus) {
    setSeenFocus(focus);
    if (focus !== null) {
      setFrom(focus.day);
      setTo(focus.day);
    }
  }
  const items: LegacyReturn[] = list.data?.pages.flatMap((p) => p.items) ?? [];
  const settled = !list.isFetching;
  useEffect(() => {
    if (focus === null || !settled) return;
    document.getElementById(`kien-${focus.id}`)?.scrollIntoView({ block: "center" });
  }, [focus, settled, items.length]);

  const groups = groupByDay(items);
  const totals = returnCounts(items);
  const more = list.hasNextPage;
  const name = (id: string) => warehouses.data?.find((w) => w.id === id)?.name ?? "";

  return (
    <div className="stk-stack m7-list">
      <h2>Đã nhập</h2>
      <p className="small muted">
        {items.length > 0
          ? more
            ? `Đã tải ${fmtInt(items.length)} kiện, còn nữa. Bấm "Xem thêm" hoặc thu hẹp khoảng ngày.`
            : `${fmtInt(items.length)} kiện · ${fmtInt(totals.total)} cái${totals.damaged > 0 ? ` (${fmtInt(totals.damaged)} hỏng)` : ""} trong ${fmtInt(groups.length)} ngày`
          : "Kiện đã nhập theo ngày, mới nhất trên đầu."}
      </p>
      <div className="m7-two">
        <DateField label="Từ ngày" value={from} max={to} onChange={setFrom} />
        <DateField label="Đến ngày" value={to} min={from} onChange={setTo} />
      </div>

      <LoadingState active={list.isPending} label="Đang tải danh sách kiện" kind="lines" />
      {list.isError && (
        <ErrorState
          title="Chưa tải được danh sách."
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
          retrying={list.isFetching}
        />
      )}
      {list.isSuccess && items.length === 0 && !more && (
        <EmptyState
          title={`Chưa nhập kiện nào từ ${formatVnDate(from)} đến ${formatVnDate(to)}`}
          text="Đổi khoảng ngày, hoặc nhập kiện đầu tiên."
        />
      )}
      {groups.map((g) => (
        <div className="day" key={g.day}>
          <h3>{dayTitle(g.day, g.items.length)}</h3>
          {g.items.map((r) => {
            const c = returnCounts(r);
            return (
              <div className="m7-qrow" id={`kien-${r.id}`} key={r.id}>
                <div className="m7-qmain">
                  <span>
                    <span className="bold">{r.reference}</span>{" "}
                    <span className="small muted">{`· ${shortTime(r.createdAt).slice(0, 5)} · ${r.createdBy.name}`}</span>
                  </span>
                  <span className="small">
                    {[name(r.warehouseId), `${fmtInt(c.sellable)} bán lại được`].filter((x) => x !== "").join(" · ")}
                    {c.damaged > 0 && (
                      <>
                        {", "}
                        <span className="bold">{`${fmtInt(c.damaged)} hỏng`}</span>
                      </>
                    )}
                  </span>
                </div>
                <Button variant="text" size="sm" to={`/kho/phieu/${r.stockDocumentId}`}>
                  Phiếu nhập
                </Button>
              </div>
            );
          })}
        </div>
      ))}
      {more && (
        <Button
          variant="secondary"
          loading={list.isFetchingNextPage}
          loadingLabel="Đang tải thêm"
          onClick={() => {
            void list.fetchNextPage();
          }}
        >
          Xem thêm
        </Button>
      )}
    </div>
  );
}
