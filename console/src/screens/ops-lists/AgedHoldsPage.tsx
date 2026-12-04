// Giữ hàng quá hạn /ops/aged-holds (kế hoạch M3 Task 135; KH09; dựng lại bằng src/ui, Task 571). Chỉ đọc: đang giữ quá 20
// ngày, đang giao quá 180 ngày. KHÔNG có nút nhả hàng: người xử lý mở đơn (hủy đơn thì hàng về "có thể bán", hay liên hệ
// hãng). Chỉ hiện kho người xem có quyền xem (máy chủ lọc).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listAgedReservations, listWarehouses, type AgedReservation } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button, DataTable, Segmented, StatusChip, type DataColumn } from "../../ui";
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
      phone: "title",
      cell: (r) => (
        <Link className="num bold" to={`/don/${r.orderId}`}>
          {r.orderCode}
        </Link>
      ),
    },
    {
      key: "state",
      header: "Trạng thái",
      phone: "badge",
      // Giữ hàng quá hạn: việc cần chú ý (vàng), không phải lỗi.
      cell: (r) => <StatusChip tone="attention">{agedState(r)}</StatusChip>,
    },
    {
      key: "sku",
      header: "Mẫu · kho",
      truncate: true,
      phone: "meta",
      cell: (r) => `${r.sku} · ${name(r.warehouseId)}`,
    },
    // Thẻ điện thoại (ux-0312): SL bên phải hàng mẫu · kho, ngày giữ thành dòng phụ; chữ "SL", "Giữ từ" chỉ hiện trên thẻ.
    {
      key: "qty",
      header: "SL",
      kind: "number",
      phone: "value",
      cell: (r) => (
        <span className="num">
          <span className="ops-ph">SL </span>
          {r.quantity}
        </span>
      ),
    },
    {
      key: "since",
      header: "Từ ngày",
      kind: "date",
      phone: "meta",
      cell: (r) => (
        <span className="num">
          <span className="ops-ph">Giữ từ </span>
          {dayMonth(r.since)}
        </span>
      ),
    },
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
    <OpsFrame title="Giữ hàng quá hạn" meta="Chỉ hiện kho bạn có quyền xem · hệ thống không tự trả hàng về kho">
      <div className="ops-filters">
        <Segmented
          label="Trạng thái hàng"
          value={state}
          options={STATE_FILTERS}
          onChange={(v) => {
            setState(v === "held" || v === "in_transit" ? v : "");
          }}
        />
      </div>
      <DataTable
        caption="Hàng giữ quá hạn"
        columns={columns}
        rowKey={(r) => r.reservationId}
        empty={{ title: "Không có hàng giữ quá hạn", text: "Hàng giữ hay đang giao quá lâu sẽ hiện ở đây." }}
        {...pagedTable(list, "dòng")}
      />
    </OpsFrame>
  );
}
