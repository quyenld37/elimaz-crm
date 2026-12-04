// Phiếu nhặt hàng /warehouse/picking-list?shipmentIds=…&warehouseId=… (mockup docs/mockups/m3/kho.html trạng thái C;
// HV25, chủ shop OK 21/11): trang in A4 đen trắng, gom theo mẫu rồi kê theo đơn; API không trả địa chỉ, SĐT khách nên
// trang không có. Nút "In" gọi hộp in của trình duyệt; @media print (warehouse.css) chỉ in tờ phiếu.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { getPickingList, listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { formatMoney } from "../products/productRules";
import { MAX_SELECT, carrierName } from "./warehouseRules";
import "./warehouse.css";
import { Button, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, Stack } from "../../ui";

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
  const crumbs = [{ label: "Đóng gói", to: "/warehouse/pack" }, { label: "Phiếu nhặt hàng" }];

  if (ids.length === 0) {
    return (
      <Stack gap="lg">
        <PageHeader title="Phiếu nhặt hàng" crumbs={crumbs} />
        <EmptyState
          title="Chưa chọn vận đơn"
          text='Chọn vận đơn ở màn Đóng gói rồi bấm "In phiếu nhặt".'
          action={{ label: "Về Đóng gói", to: "/warehouse/pack" }}
        />
      </Stack>
    );
  }
  if (list.isError) {
    return (
      <Stack gap="lg">
        <PageHeader title="Phiếu nhặt hàng" crumbs={crumbs} />
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      </Stack>
    );
  }
  if (list.data === undefined) return <LoadingState active label="Đang tải phiếu nhặt" kind="lines" />;
  const { lines, orders } = list.data;
  const items = orders.reduce((s, o) => s + o.itemCount, 0);
  return (
    <Stack gap="lg">
      <div className="no-print">
        <PageHeader
          title="Phiếu nhặt hàng"
          crumbs={crumbs}
          actions={
            <Button
              variant="primary"
              onClick={() => {
                window.print();
              }}
            >
              In
            </Button>
          }
        />
      </div>
      <div className="paper" aria-label="Phiếu nhặt hàng">
        <div>
          <h2>{`Phiếu nhặt hàng${whName === undefined ? "" : ` · ${whName}`}`}</h2>
          <p className="small">{`In ${shortTime(printedAt)} · ${String(orders.length)} đơn · ${String(items)} món`}</p>
        </div>
        <DataTable
          caption="Gom theo mẫu"
          rows={lines}
          rowKey={(l) => l.sku}
          columns={[
            { key: "sku", header: "Mẫu", phone: "title", cell: (l) => <span className="num bold">{l.sku}</span> },
            {
              key: "name",
              header: "Tên",
              phone: "meta",
              cell: (l) => (
                <span className="clamp2">{l.variant === undefined ? l.name : `${l.name} · ${l.variant}`}</span>
              ),
            },
            { key: "qty", header: "SL", kind: "number", phone: "value", cell: (l) => l.qty },
            { key: "orders", header: "Đơn", cell: (l) => <span className="small num">{l.orderCodes.join(", ")}</span> },
          ]}
        />
        <DataTable
          caption="Kê theo đơn"
          rows={orders}
          rowKey={(o) => o.code}
          columns={[
            { key: "code", header: "Đơn", phone: "title", cell: (o) => <span className="num bold">{o.code}</span> },
            {
              key: "track",
              header: "Vận đơn",
              phone: "meta",
              cell: (o) => <span className="num">{o.trackingCode ?? o.shipmentCode}</span>,
            },
            {
              key: "carrier",
              header: "Hãng",
              cell: (o) => (o.carrier === "self" ? "Tự giao" : carrierName(o.carrier)),
            },
            { key: "items", header: "Món", kind: "number", cell: (o) => o.itemCount },
            {
              key: "cod",
              header: "Thu hộ",
              kind: "money",
              phone: "value",
              cell: (o) => formatMoney(o.codAmount),
            },
          ]}
        />
        <p className="xs">Trang in theo khổ A4, chữ đen; không in địa chỉ, SĐT khách (nhãn hãng đã có).</p>
      </div>
    </Stack>
  );
}
