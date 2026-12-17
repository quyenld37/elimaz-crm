// Đơn kẹt /ops/stuck (kế hoạch M3 Task 135; VC16; dựng lại bằng src/ui, Task 571). Vận đơn hãng lâu không cập nhật quá
// ngưỡng của từng trạng thái, hoặc lệnh gửi hãng không chạy xong. "Đồng bộ lại" tra hãng ngay (một việc mỗi phút mỗi
// vận đơn); "Mở đơn" sang trang đơn.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listStuckShipments, syncShipment, type StuckShipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../shared";
import { Button, DataTable, Notice, StatusChip, statusTone, type DataColumn, Tip } from "../../ui";
import { carrierName } from "../shipping/QuoteTable";
import { statusText, syncErrorText } from "../shipping/shipmentRules";
import { clock, dayMonth } from "./opsRules";
import { headers, reloadOps, stuckKey, useOpsCounts, useOpsPaged, usePerms } from "./opsData";
import { OpsFrame, pagedTable, refreshError } from "./OpsTabs";
import "./ops.css";

const hasSyncError = (s: StuckShipment) =>
  s.lastSyncedAt !== undefined && s.lastSyncError !== undefined && s.lastSyncError !== "";

function syncText(s: StuckShipment): string {
  if (s.status === "creating") return "Lệnh gửi không chạy xong";
  if (s.lastSyncedAt === undefined) return "Chưa hỏi hãng";
  const err = s.lastSyncError === undefined || s.lastSyncError === "" ? "đạt" : syncErrorText(s.lastSyncError);
  return `${clock(s.lastSyncedAt)} · ${dayMonth(s.lastSyncedAt)} · ${err}`;
}

export function StuckPage() {
  const qc = useQueryClient();
  const perms = usePerms();
  const [syncing, setSyncing] = useState<string | null>(null);
  const counts = useOpsCounts().data;
  const { list } = useOpsPaged(stuckKey(), (query) => unwrap(listStuckShipments({ query })));
  const sync = useWriteAction((key, id: string) => unwrap(syncShipment({ path: { id }, headers: headers(key) })));
  const canSync = perms.can("fulfillment.read");
  const columns: DataColumn<StuckShipment>[] = [
    {
      key: "order",
      header: "Đơn · vận đơn",
      phone: "title",
      cell: (s) => (
        <span className="ops-who">
          {s.orderId === undefined ? (
            <span className="num bold">{s.orderCode}</span>
          ) : (
            <Link className="num bold" to={`/don/${s.orderId}`}>
              {s.orderCode}
            </Link>
          )}
          <span className="xs muted num">
            {[
              carrierName(s.carrierKey, s.carrierKey),
              s.trackingCode ?? (s.status === "creating" ? "Chưa có mã hãng" : ""),
            ]
              .filter((x) => x !== "")
              .join(" · ")}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      // Chip ghi trạng thái ngắn của CRM; nhãn dài của hãng (nếu khác) là dòng phụ, đủ chữ ở title.
      cell: (s) => (
        <span className="ops-who">
          <StatusChip tone={statusTone("shipment", s.status)}>{statusText({ status: s.status })}</StatusChip>
          {statusText(s) !== statusText({ status: s.status }) && (
            <Tip text={statusText(s)}>
              <span className="xs muted ops-carrier">{statusText(s)}</span>
            </Tip>
          )}
        </span>
      ),
    },
    {
      key: "age",
      header: "Không cập nhật",
      kind: "number",
      phone: "value",
      cell: (s) => <span className="num">{`${String(s.hoursSinceUpdate)} giờ`}</span>,
    },
    {
      key: "sync",
      header: "Lần CRM hỏi hãng",
      phone: "meta",
      cell: (s) => <span className={hasSyncError(s) ? "small num err-text" : "small num"}>{syncText(s)}</span>,
    },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (s) => (
        <span className="c-act">
          {canSync && s.status !== "creating" && (
            <Button
              size="sm"
              loading={sync.pending && syncing === s.shipmentId}
              disabled={sync.pending && syncing !== s.shipmentId}
              onClick={() => {
                setSyncing(s.shipmentId);
                void sync.run(s.shipmentId).then(() => {
                  reloadOps(qc);
                });
              }}
            >
              Đồng bộ lại
            </Button>
          )}
          {s.orderId !== undefined && (
            <Button size="sm" to={`/don/${s.orderId}`}>
              {s.status === "creating" ? "Mở đơn, xử lý" : "Mở đơn"}
            </Button>
          )}
        </span>
      ),
    },
  ];
  const stale = refreshError(list);
  const total = counts?.stuck;
  const meta = `${total === undefined ? "Vận đơn" : `${total.toLocaleString("vi-VN")} vận đơn`} · ngưỡng ở Cài đặt vận chuyển`;
  return (
    <OpsFrame title="Đơn kẹt" meta={meta}>
      {sync.message !== null && <Notice tone="err">{sync.message}</Notice>}
      {stale !== null && <Notice tone="err">{stale}</Notice>}
      <DataTable
        caption="Đơn kẹt"
        columns={columns}
        rowKey={(s) => s.shipmentId}
        empty={{ title: "Không có đơn kẹt", text: "Vận đơn nào hãng lâu không cập nhật sẽ vào đây." }}
        refreshing={sync.pending}
        {...pagedTable(list, "vận đơn")}
      />
    </OpsFrame>
  );
}
