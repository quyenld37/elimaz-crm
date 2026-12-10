// Tab "Đợt mã" của màn Quà sinh nhật (kế hoạch M5 Task 209, mockup trạng thái D; WB05): đợt mã quà sinh nhật mới nhất
// trước (listCouponBatches?purpose=birthday; "Mã chuyển từ website cũ" là purpose=imported) với số đã tặng, đã dùng,
// hết hạn của từng đợt (Task 487), tải thêm theo con trỏ;
// "Mở" mở chi tiết đợt ở khung bên phải (W8). Chỉ xem: phát mã do lượt phát của CRM làm.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listCouponBatches, type CouponBatchPage } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, DataTable, Drawer } from "../../ui";
import { Pick } from "../web-campaigns/CampaignList";
import { BatchDetail } from "./BatchDetail";
import { ErrorBox } from "./BirthdayParts";
import { birthdayKey } from "./birthdayData";
import { fullDate } from "./birthdayRules";

const PAGE = 50;
type Purpose = "birthday" | "imported";
const PURPOSES: readonly [Purpose, string][] = [
  ["birthday", "Quà sinh nhật"],
  ["imported", "Mã chuyển từ website cũ"],
];

export function BatchList(o: { open: string; onOpen: (id: string) => void; onClose: () => void }) {
  const [purpose, setPurpose] = useState<Purpose>("birthday");
  const list = useInfiniteQuery({
    queryKey: birthdayKey("batches", purpose),
    initialPageParam: "",
    getNextPageParam: (last: CouponBatchPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        listCouponBatches({ query: { purpose, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) } }),
      ),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  function body() {
    if (list.isError) return <ErrorBox error={list.error} />;
    if (!list.isSuccess) return null;
    if (rows.length === 0)
      return (
        <div className="empty">
          <h2>Chưa có đợt mã nào</h2>
          <p className="muted">Lượt phát quà tạo mỗi ngày một đợt khi có khách đến hạn.</p>
        </div>
      );
    return (
      <>
        <DataTable
          caption="Đợt mã"
          more={{
            shown: rows.length,
            hasMore: list.hasNextPage,
            noun: "đợt",
            onMore: () => void list.fetchNextPage(),
            loading: list.isFetchingNextPage,
          }}
          rows={rows}
          rowKey={(b) => b.id}
          columns={[
            {
              key: "name",
              header: "Đợt",
              cell: (b) => (
                <>
                  <b>{b.name}</b>
                  <br />
                  <span className="small muted">{`tạo ${fullDate(b.createdAt)}`}</span>
                </>
              ),
            },
            { key: "qty", header: "Mã", align: "right", cell: (b) => b.quantity },
            { key: "given", header: "Đã tặng", align: "right", cell: (b) => b.givenCount ?? 0 },
            { key: "used", header: "Đã dùng", align: "right", cell: (b) => b.usedCount ?? 0 },
            { key: "expired", header: "Hết hạn", align: "right", cell: (b) => b.expiredCount ?? 0 },
            {
              key: "act",
              header: "Thao tác",
              cell: (b) =>
                b.quantity > 0 ? (
                  <Button
                    size="sm"
                    variant="text"
                    onClick={() => {
                      o.onOpen(b.id);
                    }}
                  >
                    Mở
                  </Button>
                ) : (
                  <span className="small muted">Không có khách đến hạn</span>
                ),
            },
          ]}
        />
      </>
    );
  }

  return (
    <>
      <div className="toolbar">
        <Pick
          label="Loại đợt"
          value={purpose}
          options={PURPOSES.map(([v, t]): [string, string] => [v, t])}
          onPick={(v) => {
            setPurpose(v === "imported" ? "imported" : "birthday");
          }}
        />
      </div>
      {body()}
      <Drawer open={o.open !== ""} onClose={o.onClose} title="Chi tiết đợt mã">
        {o.open !== "" && <BatchDetail id={o.open} />}
      </Drawer>
    </>
  );
}
