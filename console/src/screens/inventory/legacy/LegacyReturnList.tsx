// Danh sách kiện hàng hoàn của đơn cũ đã nhập, theo ngày (Task 273, HV11; Task 641 S15: cột phải luôn thấy; Task 729 làm
// lại trên khung). Mặc định 7 ngày gần nhất (giờ Việt Nam); còn trang sau thì không coi là hết. Task 729: giữ "Xem thêm"
// (danh sách nhóm theo ngày trong một cột hẹp, thanh phân trang không hợp).
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listLegacyReturns, type LegacyReturn } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EmptyBlock,
  ErrorLine,
  LoadingLines,
  OneLine,
  Section,
  formatCount,
  formatDateTime,
} from "../../../shared/khung";
import { useWarehouses } from "../inventoryData";
import { dayTitle, formatVnDate, groupByDay, returnCounts, vnToday } from "./legacyRules";

const PAGE = 100;

export function LegacyReturnList(props: { focus: { day: string; id: string } | null; refreshKey: number }) {
  const { focus, refreshKey } = props;
  const [from, setFrom] = useState(() => vnToday(6));
  const [to, setTo] = useState(() => vnToday());
  const warehouses = useWarehouses();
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
    <Section title="Đã nhập">
      <div className="flex min-w-0 flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {items.length > 0
            ? more
              ? `Đã tải ${formatCount(items.length)} kiện, còn nữa. Bấm "Xem thêm" hoặc thu hẹp khoảng ngày.`
              : `${formatCount(items.length)} kiện · ${formatCount(totals.total)} cái${totals.damaged > 0 ? ` (${formatCount(totals.damaged)} hỏng)` : ""} trong ${formatCount(groups.length)} ngày`
            : "Kiện đã nhập theo ngày, mới nhất trên đầu."}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="hoan-tu">Từ ngày</Label>
            <Input
              id="hoan-tu"
              type="date"
              value={from}
              max={to}
              onChange={(e) => {
                if (e.target.value !== "") setFrom(e.target.value);
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="hoan-den">Đến ngày</Label>
            <Input
              id="hoan-den"
              type="date"
              value={to}
              min={from}
              onChange={(e) => {
                if (e.target.value !== "") setTo(e.target.value);
              }}
            />
          </div>
        </div>
        {list.isPending && <LoadingLines rows={4} />}
        {list.isError && (
          <ErrorLine
            text="Chưa tải được danh sách."
            action={
              <>
                {list.error instanceof ApiError && list.error.requestId !== undefined && (
                  <p>{`Mã yêu cầu ${list.error.requestId}`}</p>
                )}
                <Button size="sm" variant="outline" disabled={list.isFetching} onClick={() => void list.refetch()}>
                  Thử lại
                </Button>
              </>
            }
          />
        )}
        {list.isSuccess && items.length === 0 && !more && (
          <EmptyBlock
            title={`Chưa nhập kiện nào từ ${formatVnDate(from)} đến ${formatVnDate(to)}`}
            text="Đổi khoảng ngày, hoặc nhập kiện đầu tiên."
          />
        )}
        {groups.map((g) => (
          <section key={g.day} className="flex min-w-0 flex-col gap-1">
            <h3 className="text-sm font-semibold">{dayTitle(g.day, g.items.length)}</h3>
            <ul className="flex min-w-0 flex-col divide-y">
              {g.items.map((r) => {
                const c = returnCounts(r);
                return (
                  <li className="flex min-w-0 items-center gap-2 py-2" id={`kien-${r.id}`} key={r.id}>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate font-medium">{r.reference}</span>
                        <OneLine
                          className="text-sm text-muted-foreground"
                          text={`· ${formatDateTime(r.createdAt).slice(-5)} · ${r.createdBy.name}`}
                        />
                      </span>
                      <span className="text-sm">
                        {[name(r.warehouseId), `${formatCount(c.sellable)} bán lại được`]
                          .filter((x) => x !== "")
                          .join(" · ")}
                        {c.damaged > 0 && (
                          <>
                            {", "}
                            <span className="font-semibold">{`${formatCount(c.damaged)} hỏng`}</span>
                          </>
                        )}
                      </span>
                    </div>
                    <Button variant="link" size="sm" asChild>
                      <Link to={`/kho/phieu?mo=${r.stockDocumentId}`}>Phiếu nhập</Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {more && (
          <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? "Đang tải thêm…" : "Xem thêm"}
          </Button>
        )}
      </div>
    </Section>
  );
}
