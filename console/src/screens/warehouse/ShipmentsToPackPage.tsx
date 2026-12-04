// Màn Đóng gói /warehouse/pack (kế hoạch M3 Task 136; mockup docs/mockups/m3/kho.html trạng thái A, B, E; HV23, HV24,
// chủ shop OK 21/11). Vận đơn "Chờ thu gom" của một kho; chọn nhiều dòng → thanh đen: In nhãn (hộp kết quả theo lô),
// In phiếu nhặt (trang in, tab mới), Đang đóng gói, Đã đóng gói (chỉ đi tới; máy chủ trả kết quả từng đơn). Danh sách
// tải theo con trỏ, tự tải lại khi có báo hiệu order.changed.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  createLabelBatch,
  listOrders,
  listWarehouses,
  setPackingStatus,
  type LabelBatchCreated,
  type OrderListItem,
  type PackingResultList,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { ORDER_TOPIC, usePerms } from "../don/orderData";
import { warehouseSearchHint } from "../inventory/WarehouseSelect";
import { formatMoney } from "../products/productRules";
import { LabelBatchDialog } from "./LabelBatchDialog";
import {
  MAX_SELECT,
  PACK_FILTERS,
  PACK_FILTER_TEXT,
  PACK_TEXT,
  PACK_TONE,
  carrierName,
  labelCell,
  packFilterQuery,
  packingMessage,
  selectionText,
  type PackFilter,
  type PackTo,
} from "./warehouseRules";
import "../don/don.css";
import "./warehouse.css";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Select,
  Stack,
  StatusChip,
  Tabs,
} from "../../ui";

const PAGE = 50;

type Act = { kind: "label"; shipmentIds: string[] } | { kind: "pack"; orderIds: string[]; to: PackTo };
type ActResult = { kind: "label"; data: LabelBatchCreated } | { kind: "pack"; data: PackingResultList };

async function sendAct(key: string, a: Act): Promise<ActResult> {
  const headers = { "Idempotency-Key": key };
  if (a.kind === "label") {
    const data = await unwrap(createLabelBatch({ body: { shipmentIds: a.shipmentIds }, headers }));
    return { kind: "label", data };
  }
  const data = await unwrap(setPackingStatus({ body: { orderIds: a.orderIds, to: a.to }, headers }));
  return { kind: "pack", data };
}

/** Dòng phụ dưới mã đơn: hãng · mã vận đơn. */
const trackText = (o: OrderListItem) =>
  `${carrierName(o.shipment?.carrierKey ?? "")} · ${o.shipment?.trackingCode ?? o.shipment?.code ?? ""}`;

/** Đường trang in phiếu nhặt của các vận đơn đã chọn (mở ở tab mới). */
export function pickingListPath(shipmentIds: readonly string[], warehouseId: string): string {
  const q = new URLSearchParams();
  for (const id of shipmentIds) q.append("shipmentIds", id);
  if (warehouseId !== "") q.set("warehouseId", warehouseId);
  return `/warehouse/picking-list?${q.toString()}`;
}

export function ShipmentsToPackPage() {
  const qc = useQueryClient();
  const perms = usePerms();
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const active = (warehouses.data ?? []).filter((w) => w.status === "active");
  const [picked, setPicked] = useState("");
  const warehouseId = picked !== "" ? picked : (active[0]?.id ?? "");
  const [filter, setFilter] = useState<PackFilter>("all");
  const [selected, setSelected] = useState<ReadonlyMap<string, OrderListItem>>(new Map());
  const [capped, setCapped] = useState(false);
  const [toast, setToast] = useState<{ text: string; first?: string } | null>(null);
  const [labels, setLabels] = useState<{ created: LabelBatchCreated; rows: OrderListItem[] } | null>(null);
  const write = useWriteAction(sendAct);

  const params = { shipmentStatus: ["awaiting_pickup" as const], warehouseId, limit: PAGE, ...packFilterQuery(filter) };
  const list = useInfiniteQuery({
    queryKey: queryKey(ORDER_TOPIC, "pack", params),
    queryFn: ({ pageParam }) =>
      unwrap(listOrders({ query: { ...params, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
    enabled: warehouseId !== "",
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const busy = write.pending;

  const changeView = (f: () => void) => {
    f();
    setSelected(new Map());
    setCapped(false);
    setToast(null);
  };
  /** DataTable báo tập mã mới: giữ phần đã chọn, thêm theo thứ tự dòng tới MAX_SELECT (bỏ chọn thì bỏ ngay).
   * Bỏ chọn cả loạt khi trang dài hơn trần đã có nút "Bỏ chọn" trên thanh chọn. */
  const applySelection = (next: ReadonlySet<string>) => {
    setCapped(false);
    const n = new Map<string, OrderListItem>();
    for (const [id, o] of selected) if (next.has(id)) n.set(id, o);
    for (const r of rows) {
      if (!next.has(r.id) || n.has(r.id)) continue;
      if (n.size >= MAX_SELECT) {
        setCapped(true);
        break;
      }
      n.set(r.id, r);
    }
    setSelected(n);
  };
  const chosen = [...selected.values()];
  const shipmentIds = chosen.flatMap((o) => (o.shipment?.id === undefined ? [] : [o.shipment.id]));

  const printLabels = async () => {
    setToast(null);
    const r = await write.run({ kind: "label", shipmentIds });
    if (r.ok && r.data.kind === "label") setLabels({ created: r.data.data, rows: chosen });
  };
  const pack = async (to: PackTo) => {
    setToast(null);
    const byId = new Map(selected);
    const r = await write.run({ kind: "pack", orderIds: chosen.map((o) => o.id), to });
    if (!r.ok || r.data.kind !== "pack") return;
    const further = r.data.data.items.find((i) => i.result === "already_further");
    setToast({ text: packingMessage(to, r.data.data.items, byId), first: further?.orderId });
    setSelected(new Map());
    setCapped(false);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "pack") });
  };

  return (
    <div className="pk">
      <Stack gap="lg">
        <PageHeader
          title="Đóng gói và in nhãn"
          meta="Vận đơn chờ thu gom của kho bạn có quyền. Chọn nhiều dòng để in nhãn theo lô, in phiếu nhặt, đánh dấu đóng gói."
        />
        <Stack gap="md">
          <Tabs
            label="Lọc vận đơn"
            value={filter}
            tabs={PACK_FILTERS.map((f) => ({ key: f, label: PACK_FILTER_TEXT[f] }))}
            onChange={(k) => {
              const f = PACK_FILTERS.find((x) => x === k);
              if (f !== undefined)
                changeView(() => {
                  setFilter(f);
                });
            }}
          />
          <div className="pk-filters">
            <div className="pk-wh">
              <Select
                label="Kho"
                hideLabel
                placeholder={warehouseSearchHint(active.length)}
                value={warehouseId}
                options={active.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(id) => {
                  changeView(() => {
                    setPicked(id);
                  });
                }}
              />
            </div>
          </div>

          {chosen.length > 0 && (
            <div className="selbar" role="toolbar" aria-label="Thao tác với vận đơn đã chọn">
              <span className="grow">{selectionText(chosen)}</span>
              <Button
                disabled={busy}
                onClick={() => {
                  setSelected(new Map());
                  setCapped(false);
                }}
              >
                Bỏ chọn
              </Button>
              {perms.can("fulfillment.print") && (
                <>
                  <Button disabled={busy} onClick={() => void printLabels()}>
                    In nhãn
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      window.open(pickingListPath(shipmentIds, warehouseId), "_blank", "noopener");
                    }}
                  >
                    In phiếu nhặt
                  </Button>
                </>
              )}
              {perms.can("fulfillment.pack") && (
                <>
                  <Button disabled={busy} onClick={() => void pack("picking")}>
                    Đang đóng gói
                  </Button>
                  <Button variant="primary" disabled={busy} onClick={() => void pack("packed")}>
                    Đã đóng gói
                  </Button>
                </>
              )}
            </div>
          )}
          {labels === null && write.message !== null && <Notice tone="err">{write.message}</Notice>}
          {toast !== null && (
            <div className="toast" role="status">
              <span className="grow">{toast.text}</span>
              {toast.first !== undefined && <Button to={`/don/${toast.first}`}>Xem đơn</Button>}
            </div>
          )}

          {warehouses.isError ? (
            <ErrorState error={warehouses.error} onRetry={() => void warehouses.refetch()} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : warehouses.isSuccess && active.length === 0 ? (
            <EmptyState title="Không có kho đang dùng" text="Bạn chưa được giao kho nào, hoặc mọi kho đã đóng." />
          ) : list.data === undefined ? (
            <LoadingState active label="Đang tải vận đơn" kind="lines" />
          ) : rows.length === 0 ? (
            <EmptyState title="Không có đơn chờ đóng gói" text="Đơn gửi hãng xong sẽ vào đây." />
          ) : (
            <>
              <DataTable
                caption="Vận đơn chờ đóng gói"
                rows={rows}
                more={{
                  shown: rows.length,
                  hasMore: list.hasNextPage,
                  noun: "vận đơn",
                  onMore: () => void list.fetchNextPage(),
                  loading: list.isFetchingNextPage,
                }}
                rowKey={(o) => o.id}
                refreshing={busy}
                selection={{
                  selected: new Set(selected.keys()),
                  onChange: applySelection,
                  rowLabel: (o) => `Chọn ${o.code}`,
                }}
                columns={[
                  {
                    key: "code",
                    header: "Đơn · vận đơn",
                    phone: "title",
                    cell: (o) => (
                      <span className="who-c">
                        <Link className="cell-a num bold" to={`/don/${o.id}`} title={o.code}>
                          {o.code}
                        </Link>
                        <span className="small muted num" title={trackText(o)}>
                          {trackText(o)}
                        </span>
                      </span>
                    ),
                  },
                  { key: "items", header: "Món", kind: "number", cell: (o) => o.itemCount },
                  {
                    key: "label",
                    header: "Nhãn",
                    phone: "meta",
                    cell: (o) => {
                      const lbl = labelCell(o);
                      return <span className={lbl.muted ? "small muted" : "small"}>{lbl.text}</span>;
                    },
                  },
                  {
                    key: "pack",
                    header: "Đóng gói",
                    phone: "badge",
                    cell: (o) => {
                      const st = o.packingStatus ?? "none";
                      return <StatusChip tone={PACK_TONE[st]}>{PACK_TEXT[st]}</StatusChip>;
                    },
                  },
                  {
                    key: "cod",
                    header: "Thu hộ",
                    kind: "money",
                    phone: "value",
                    cell: (o) => formatMoney(o.codAmount),
                  },
                ]}
              />
              {capped ? (
                <p className="small err-text" role="alert">
                  {`Đã chọn đủ ${String(MAX_SELECT)} dòng, chưa chọn thêm được. Bỏ bớt dòng rồi chọn tiếp.`}
                </p>
              ) : (
                <p className="small muted pk-cap">{`Chọn tối đa ${String(MAX_SELECT)} dòng mỗi lần`}</p>
              )}
            </>
          )}
        </Stack>
      </Stack>

      {labels !== null && (
        <LabelBatchDialog
          created={labels.created}
          rows={labels.rows}
          canReadAccounts={perms.can("fulfillment.carrier_accounts.read")}
          onClose={() => {
            setLabels(null);
            write.reset();
          }}
        />
      )}
    </div>
  );
}
