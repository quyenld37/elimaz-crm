// Cần xem /ops/review (kế hoạch M3 Task 135; VC18; dựng lại bằng src/ui, Task 571). Mỗi việc một câu hướng dẫn (do máy
// chủ viết theo loại) và nút xử lý theo loại (QĐ-135-e): "Không rõ đã tạo" → Đã tạo / Chưa tạo (resolveShipmentCreate);
// loại khác → Đã xử lý kèm cách xử lý (resolveShipmentAnomaly). Lọc theo loại ở trình duyệt.
import { useState } from "react";
import { Link } from "react-router";
import { listShipmentsForReview, type ShipmentReviewItem } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, DataTable, Segmented, type DataColumn } from "../../ui";
import { ResolveAnomalyDialog, ResolveCreateDialog } from "./ReviewDialogs";
import { reviewKey, useOpsPaged, usePerms } from "./opsData";
import { isCreateDoubt, kindCounts, openOrderOnly, orderActionLabel, reviewKindLabel } from "./opsRules";
import { OpsFrame, pagedTable } from "./OpsTabs";
import "./ops.css";

/** Nhãn nút lọc không dài quá khung (loại lạ hiện nguyên mã): cắt "…" ở 20 ký tự. */
const clipLabel = (t: string) => (t.length > 20 ? `${t.slice(0, 19)}…` : t);

interface Pick {
  item: ShipmentReviewItem;
  how: "created" | "not_created" | "anomaly";
}

export function ReviewPage() {
  const perms = usePerms();
  const [kind, setKind] = useState("");
  const [pick, setPick] = useState<Pick | null>(null);
  const { list } = useOpsPaged(reviewKey(), (query) => unwrap(listShipmentsForReview({ query })));
  const rows = list.data?.pages.flatMap((p) => p.items);
  const kinds = kindCounts(rows ?? []);
  const shown = kind === "" ? rows : rows?.filter((r) => r.kind === kind);
  const total = list.data?.pages[0]?.counts.review;
  const canFix = perms.can("fulfillment.correct");
  const canShip = perms.can("fulfillment.ship");
  const columns: DataColumn<ShipmentReviewItem>[] = [
    {
      key: "order",
      header: "Đơn · loại",
      phone: "title",
      cell: (it) => (
        <span className="ops-who">
          {it.orderId === undefined ? (
            <span className="num bold">{it.orderCode}</span>
          ) : (
            <Link className="num bold" to={`/don/${it.orderId}`}>
              {it.orderCode}
            </Link>
          )}
          <span className="xs muted">{reviewKindLabel(it.kind)}</span>
        </span>
      ),
    },
    {
      key: "todo",
      header: "Cần làm",
      phone: "meta",
      cell: (it) => <span className="small wrap-any">{it.label}</span>,
    },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (it) => (
        <span className="c-act">
          {isCreateDoubt(it.kind) ? (
            <>
              <Button
                size="sm"
                disabledReason={canShip ? undefined : "Cần quyền gửi hãng ở kho của đơn"}
                onClick={() => {
                  setPick({ item: it, how: "created" });
                }}
              >
                Đã tạo
              </Button>
              <Button
                size="sm"
                disabledReason={canShip ? undefined : "Cần quyền gửi hãng ở kho của đơn"}
                onClick={() => {
                  setPick({ item: it, how: "not_created" });
                }}
              >
                Chưa tạo
              </Button>
            </>
          ) : (
            !openOrderOnly(it.kind) && (
              <Button
                size="sm"
                disabledReason={canFix ? undefined : "Cần quyền sửa vận đơn"}
                onClick={() => {
                  setPick({ item: it, how: "anomaly" });
                }}
              >
                Đã xử lý
              </Button>
            )
          )}
          {it.orderId !== undefined && (
            <Button size="sm" variant="text" to={`/don/${it.orderId}`}>
              {orderActionLabel(it.kind)}
            </Button>
          )}
        </span>
      ),
    },
  ];
  return (
    <OpsFrame
      title="Cần xem"
      meta={`${String(total ?? rows?.length ?? 0)} việc · lọc theo loại áp cho các việc đã tải`}
    >
      <div className="ops-filters">
        <Segmented
          label="Loại việc"
          value={kind}
          onChange={setKind}
          options={[
            { value: "", label: `Mọi loại · ${String(total ?? rows?.length ?? 0)}` },
            ...kinds.map((k) => ({ value: k.kind, label: `${clipLabel(reviewKindLabel(k.kind))} · ${String(k.n)}` })),
          ]}
        />
      </div>
      <DataTable
        caption="Việc cần xem"
        columns={columns}
        rowKey={(it) => it.anomalyId}
        empty={{ title: "Không có việc cần xem", text: "Vận đơn nào cần người quyết sẽ vào đây." }}
        {...pagedTable(list, "việc", shown)}
      />
      {pick !== null && pick.how === "anomaly" && (
        <ResolveAnomalyDialog
          item={pick.item}
          onClose={() => {
            setPick(null);
          }}
        />
      )}
      {pick !== null && pick.how !== "anomaly" && (
        <ResolveCreateDialog
          item={pick.item}
          result={pick.how}
          onClose={() => {
            setPick(null);
          }}
        />
      )}
    </OpsFrame>
  );
}
