// Chưa chuyển tiền /cod/overdue (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái F; Task 574:
// đổi tên "Quá hạn chưa có tiền" → "Chưa chuyển tiền", đơn lâu hơn nữa là "Chậm chuyển tiền"). Máy chủ
// (cash.ListOverdue) chọn vận đơn giao xong quá số ngày của cài đặt vận chuyển mà hãng còn giữ tiền COD.
import { Link } from "react-router";
import { listCodOverdue, type CodOverdue } from "../../api";
import { unwrap } from "../../app/errors";
import { PageHeader, Stack, StatusChip } from "../../ui";
import { overdueKey } from "./codData";
import { carrierLine, formatMoney, isLateTransfer, vnDay } from "./codRules";
import { PagedTable, usePaged } from "./Paged";
import "./cod.css";

export function OverduePage() {
  const paged = usePaged(overdueKey(), (query) => unwrap(listCodOverdue({ query })));
  return (
    <div className="cod">
      <Stack gap="lg">
        <PageHeader
          title="Chưa chuyển tiền"
          crumbs={[{ label: "Tiền COD" }, { label: "Chưa chuyển tiền" }]}
          meta='Đơn đã giao quá hạn mà hãng chưa chuyển tiền thu hộ. Quá 30 ngày ghi là "Chậm chuyển tiền".'
        />
        <PagedTable<CodOverdue>
          paged={paged}
          caption="Đơn chưa chuyển tiền"
          rowKey={(o) => o.shipmentId}
          emptyTitle="Không có đơn chưa chuyển tiền"
          emptyText="Đơn giao quá 14 ngày mà hãng chưa chuyển tiền sẽ vào đây."
          noun="đơn"
          columns={[
            {
              key: "order",
              header: "Đơn · mã vận đơn",
              phone: "title",
              cell: (o) => (
                <span className="cod-who">
                  {o.orderId === undefined ? (
                    <span className="num bold">{o.orderCode}</span>
                  ) : (
                    <Link className="cell-a num bold" to={`/don/${o.orderId}`}>
                      {o.orderCode}
                    </Link>
                  )}
                  <span className="xs muted num">{carrierLine(o.carrierKey, o.trackingCode)}</span>
                </span>
              ),
            },
            {
              key: "delivered",
              header: "Giao",
              kind: "date",
              phone: "meta",
              cell: (o) => <span className="small num">{`${vnDay(o.deliveredAt)} · ${String(o.days)} ngày`}</span>,
            },
            {
              key: "state",
              header: "Trạng thái",
              phone: "badge",
              // Chậm chuyển tiền (quá 30 ngày) là việc gấp, có chip đỏ; chưa chuyển trong hạn là chính tên màn nên không lặp
              // chip ở mọi dòng.
              cell: (o) => (isLateTransfer(o.days) ? <StatusChip tone="danger">Chậm chuyển tiền</StatusChip> : null),
            },
            {
              key: "holding",
              header: "Hãng đang giữ",
              kind: "money",
              phone: "value",
              cell: (o) => <span className="money">{formatMoney(o.carrierHolding)}</span>,
            },
          ]}
        />
      </Stack>
    </div>
  );
}
