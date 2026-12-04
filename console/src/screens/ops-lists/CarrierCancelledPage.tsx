// HVC hủy đơn /ops/carrier-cancelled (Task 571, đối chiếu Nhanh câu 9): vận đơn do hãng chủ động hủy (cancel_kind
// carrier_cancelled), mới nhất trước. Chỉ đọc: người xử lý mở đơn để báo phí lại và gửi hãng khác (hoặc hủy đơn).
import { Link } from "react-router";
import { listCarrierCancelledShipments, type CarrierCancelledShipment } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, DataTable, type DataColumn } from "../../ui";
import { carrierName } from "../shipping/QuoteTable";
import { cancelledKey, useOpsCounts, useOpsPaged } from "./opsData";
import { clock, dayMonth } from "./opsRules";
import { OpsFrame, pagedTable } from "./OpsTabs";
import "./ops.css";

const columns: DataColumn<CarrierCancelledShipment>[] = [
  {
    key: "order",
    header: "Đơn · vận đơn",
    phone: "title",
    cell: (s) => (
      <span className="ops-who">
        <Link className="num bold" to={`/don/${s.orderId}`}>
          {s.orderCode}
        </Link>
        <span className="xs muted num">
          {[carrierName(s.carrierKey, s.accountName ?? s.carrierKey), s.trackingCode ?? ""]
            .filter((x) => x !== "")
            .join(" · ")}
        </span>
      </span>
    ),
  },
  {
    key: "at",
    header: "Hãng hủy lúc",
    kind: "date",
    phone: "value",
    cell: (s) => <span className="num">{`${clock(s.cancelledAt)} · ${dayMonth(s.cancelledAt)}`}</span>,
  },
  {
    key: "why",
    header: "Lý do hãng báo",
    truncate: true,
    phone: "meta",
    cell: (s) => s.subStatus ?? "Hãng không ghi lý do",
  },
  {
    key: "act",
    header: <span className="sr-only">Thao tác</span>,
    cell: (s) => (
      <Button size="sm" to={`/don/${s.orderId}`}>
        Mở đơn
      </Button>
    ),
  },
];

export function CarrierCancelledPage() {
  const counts = useOpsCounts().data;
  const { list } = useOpsPaged(cancelledKey(), (query) => unwrap(listCarrierCancelledShipments({ query })));
  return (
    <OpsFrame
      title="Hãng hủy đơn"
      meta={`${counts === undefined ? "" : `${counts.carrierCancelled.toLocaleString("vi-VN")} vận đơn · `}mới nhất trước · không gồm vận đơn shop tự hủy`}
    >
      <DataTable
        caption="Vận đơn hãng hủy"
        columns={columns}
        rowKey={(s) => s.shipmentId}
        empty={{ title: "Không có đơn hãng hủy", text: "Vận đơn nào hãng chủ động hủy sẽ vào đây." }}
        {...pagedTable(list, "vận đơn")}
      />
    </OpsFrame>
  );
}
