// Phiếu nhặt hàng /warehouse/picking-list?shipmentIds=…&warehouseId=… (mockup docs/mockups/m3/kho.html trạng thái C;
// HV25, chủ shop OK 21/11): trang in A4 đen trắng, gom theo mẫu rồi kê theo đơn; API không trả địa chỉ, SĐT khách nên
// trang không có. Nút "In" gọi hộp in của trình duyệt; @media print (warehouse.css) chỉ in tờ phiếu.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { getPickingList, listWarehouses } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { formatMoney } from "../products/productRules";
import { MAX_SELECT, carrierName } from "./warehouseRules";
import "./warehouse.css";
import { Button, DataTable } from "../../ui";

export function PickingListPrint() {
  const [sp] = useSearchParams();
  const ids = sp.getAll("shipmentIds").slice(0, MAX_SELECT);
  const warehouseId = sp.get("warehouseId") ?? "";
  const [printedAt] = useState(() => new Date().toISOString());
  const list = useQuery({
    queryKey: queryKey("fulfillment.picking-list", ids),
    queryFn: () => unwrap(getPickingList({ query: { shipmentIds: ids } })),
    enabled: ids.length > 0,
  });
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: warehouseId !== "",
  });
  const whName = warehouses.data?.find((w) => w.id === warehouseId)?.name;
  const back = (
    <Button variant="text" to="/warehouse/pack">
      Về Đóng gói
    </Button>
  );

  if (ids.length === 0) {
    return (
      <div className="empty">
        <h2>Chưa chọn vận đơn</h2>
        <p className="small muted">Chọn vận đơn ở màn Đóng gói rồi bấm &quot;In phiếu nhặt&quot;.</p>
        {back}
      </div>
    );
  }
  if (list.isError) {
    return (
      <div className="stack-sm">
        <div className="box box-err">{errorMessage(list.error)}</div>
        {back}
      </div>
    );
  }
  if (list.data === undefined) return <p className="muted">Đang tải phiếu nhặt…</p>;
  const { lines, orders } = list.data;
  const items = orders.reduce((s, o) => s + o.itemCount, 0);
  return (
    <div className="stack">
      <div className="no-print">{back}</div>
      <div className="paper" aria-label="Phiếu nhặt hàng">
        <div className="row-between">
          <div>
            <h2>{`Phiếu nhặt hàng${whName === undefined ? "" : ` · ${whName}`}`}</h2>
            <p className="small">{`In ${shortTime(printedAt)} · ${String(orders.length)} đơn · ${String(items)} món`}</p>
          </div>
          <span className="no-print">
            <Button
              onClick={() => {
                window.print();
              }}
            >
              In
            </Button>
          </span>
        </div>
        <DataTable
          caption="Gom theo mẫu"
          rows={lines}
          rowKey={(l) => l.sku}
          columns={[
            { key: "sku", header: "Mẫu", cell: (l) => <span className="num bold">{l.sku}</span> },
            {
              key: "name",
              header: "Tên",
              cell: (l) => (
                <span className="clamp2">{l.variant === undefined ? l.name : `${l.name} · ${l.variant}`}</span>
              ),
            },
            { key: "qty", header: "SL", align: "right", cell: (l) => l.qty },
            { key: "orders", header: "Đơn", cell: (l) => <span className="small num">{l.orderCodes.join(", ")}</span> },
          ]}
        />
        <DataTable
          caption="Kê theo đơn"
          rows={orders}
          rowKey={(o) => o.code}
          columns={[
            { key: "code", header: "Đơn", cell: (o) => <span className="num bold">{o.code}</span> },
            {
              key: "track",
              header: "Vận đơn",
              cell: (o) => <span className="num">{o.trackingCode ?? o.shipmentCode}</span>,
            },
            {
              key: "carrier",
              header: "Hãng",
              cell: (o) => (o.carrier === "self" ? "Tự giao" : carrierName(o.carrier)),
            },
            { key: "items", header: "Món", align: "right", cell: (o) => o.itemCount },
            {
              key: "cod",
              header: "Thu hộ",
              align: "right",
              cell: (o) => <span className="money">{formatMoney(o.codAmount)}</span>,
            },
          ]}
        />
        <p className="xs">Trang in theo khổ A4, chữ đen; không in địa chỉ, SĐT khách (nhãn hãng đã có).</p>
      </div>
    </div>
  );
}
