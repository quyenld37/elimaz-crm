// Giữ hàng quá hạn /ops/aged-holds (kế hoạch M3 Task 135; KH09; dựng lại bằng src/ui, Task 571). Chỉ đọc: đang giữ quá 20
// ngày, đang giao quá 180 ngày. KHÔNG có nút nhả hàng: người xử lý mở đơn (hủy đơn thì hàng về "có thể bán", hay liên hệ
// hãng). Chỉ hiện kho người xem có quyền xem (máy chủ lọc).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listAgedReservations, listWarehouses, type AgedReservation } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button, DataTable, Segmented, type DataColumn } from "../../ui";
import { agedKey, useOpsPaged, usePerms } from "./opsData";
import { agedState, dayMonth } from "./opsRules";
import { OpsFrame, pagedTable } from "./OpsTabs";
import "./ops.css";

type State = "" | "held" | "in_transit";
const STATE_FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "held", label: "Đang giữ" },
  { value: "in_transit", label: "Đang giao" },
];

export function AgedHoldsPage() {
  const perms = usePerms();
  const [state, setState] = useState<State>("");
  const { list } = useOpsPaged(agedKey(state), (query) =>
    unwrap(listAgedReservations({ query: { ...query, ...(state === "" ? {} : { state }) } })),
  );
  // Tên kho: cần inventory.read; không có thì hiện mã ngắn của kho.
  const wh = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled: perms.can("inventory.read"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const name = (id: string) => wh.data?.find((w) => w.id === id)?.name ?? `Kho ${id.slice(0, 8)}`;
  const columns: DataColumn<AgedReservation>[] = [
    {
      key: "order",
      header: "Đơn",
      cell: (r) => (
        <Link className="num bold" to={`/don/${r.orderId}`}>
          {r.orderCode}
        </Link>
      ),
    },
    { key: "sku", header: "Mẫu · kho", truncate: true, cell: (r) => `${r.sku} · ${name(r.warehouseId)}` },
    { key: "state", header: "Trạng thái", cell: (r) => agedState(r) },
    { key: "qty", header: "SL", align: "right", cell: (r) => <span className="num">{r.quantity}</span> },
    { key: "since", header: "Từ ngày", cell: (r) => <span className="num">{dayMonth(r.since)}</span> },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (r) => (
        <Button size="sm" to={`/don/${r.orderId}`}>
          Mở đơn
        </Button>
      ),
    },
  ];
  return (
    <OpsFrame title="Giữ hàng quá hạn" sub="Hàng đang giữ cho đơn quá 20 ngày, hay đang giao quá 180 ngày; chỉ để xem.">
      <Segmented
        label="Trạng thái hàng"
        value={state}
        options={STATE_FILTERS}
        onChange={(v) => {
          setState(v === "held" || v === "in_transit" ? v : "");
        }}
      />
      <DataTable
        caption="Hàng giữ quá hạn"
        columns={columns}
        rowKey={(r) => r.reservationId}
        empty={{ title: "Không có hàng giữ quá hạn", text: "Hàng giữ hay đang giao quá lâu sẽ hiện ở đây." }}
        {...pagedTable(list, "dòng")}
      />
      <p className="hint">
        Hệ thống không tự trả hàng về kho. Người xử lý mở đơn: hủy đơn (hàng về "có thể bán") hoặc liên hệ hãng về kiện
        đang giao quá lâu. Chỉ hiện kho bạn có quyền xem.
      </p>
    </OpsFrame>
  );
}
