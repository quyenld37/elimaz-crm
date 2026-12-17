// Màn Đóng gói /warehouse/pack (kế hoạch M3 Task 136; mockup docs/mockups/m3/kho.html trạng thái A, B, E; HV23, HV24,
// chủ shop OK 21/11; Task 690 theo docs/mockups/ux-1212 d-kho-dong-goi, ca 16). Vận đơn "Chờ thu gom" của một kho.
// Chọn nhiều dòng → thanh chọn nhiều chung (ui/BulkBar, như màn Đơn): In nhãn k/n (hộp kết quả theo lô), Đã đóng gói
// k/n (nhiều đơn thì hỏi lại; chỉ đi tới, máy chủ trả kết quả từng đơn, báo ở ui/BulkResult), ⋯ In phiếu nhặt, Đang
// đóng gói. Bấm mã đơn mở khung làm việc của màn Đơn (OrderQuickView: in nhãn, đã đóng gói, hủy vận đơn, món cần
// nhặt), đi lần lượt các dòng của tab. Danh sách tải theo con trỏ, tự tải lại khi có báo hiệu order.changed.
// Một chỗ bấm như màn Đơn (Task 693): tích một dòng mở dòng đó ở khung; từ hai dòng chỉ còn thanh chọn nhiều.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createLabelBatch, listOrders, listWarehouses, type LabelBatchCreated, type OrderListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { OrderQuickView } from "../don/OrderQuickView";
import { ORDER_TOPIC, usePerms } from "../don/orderData";
import { warehouseSearchHint } from "../inventory/WarehouseSelect";
import { formatMoney } from "../products/productRules";
import { BulkReportView, pickingAction, shipIdsOf, usePackMany, type BulkReport } from "./bulkPack";
import { LabelBatchDialog } from "./LabelBatchDialog";
import {
  MAX_SELECT,
  PACK_FILTERS,
  PACK_FILTER_TEXT,
  PACK_TEXT,
  PACK_TONE,
  carrierName,
  labelCell,
  noCarrierLabel,
  packFilterQuery,
  type PackFilter,
  type PackTo,
} from "./warehouseRules";
import "../don/don.css";
import "./warehouse.css";
import {
  BulkBar,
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
  WorkSplit,
  useWorkQueue,
  type BulkAction,
  type DataColumn,
  Tip,
} from "../../ui";
import { PACK_GUIDE } from "./packGuide";

const PAGE = 50;
/** Cột ẩn khi khung làm việc mở (như màn Đơn), để danh sách không chật. */
const HIDE_WHEN_OPEN: ReadonlySet<string> = new Set(["items", "label"]);

/** Còn đóng gói được (máy chủ chỉ cho đi tới). */
const packable = (o: OrderListItem) => o.packingStatus !== "packed";
/** In nhãn được: như màn Đơn, chưa đóng gói, có vận đơn của hãng (tự giao không có nhãn hãng). */
const printable = (o: OrderListItem) => packable(o) && o.shipment?.id !== undefined && !noCarrierLabel(o);

/** In nhãn theo lô các vận đơn đã chọn. */
const sendLabels = (key: string, shipmentIds: string[]) =>
  unwrap(createLabelBatch({ body: { shipmentIds }, headers: { "Idempotency-Key": key } }));

/** Dòng phụ dưới mã đơn: hãng · mã vận đơn. */
const trackText = (o: OrderListItem) =>
  `${carrierName(o.shipment?.carrierKey ?? "")} · ${o.shipment?.trackingCode ?? o.shipment?.code ?? ""}`;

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
  const [report, setReport] = useState<BulkReport | null>(null);
  const [labels, setLabels] = useState<{ created: LabelBatchCreated; rows: OrderListItem[] } | null>(null);
  const write = useWriteAction(sendLabels);
  const packMany = usePackMany();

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
  const work = useWorkQueue(rows.map((o) => o.id));
  const peek = work.current;
  const busy = write.pending || packMany.pending;

  const clearSelection = () => {
    setSelected(new Map());
    setCapped(false);
  };
  const changeView = (f: () => void) => {
    f();
    clearSelection();
    setReport(null);
    work.close();
  };
  /** Lần chạm/bấm gần nhất trên bảng: chọn bằng chạm (giữ lâu, chạm thêm) không mở khung, kẻo khung phủ kín điện thoại. */
  const pointer = useRef("mouse");
  /** Phần đã chọn sau một thay đổi: từ hai dòng thì đóng khung; còn một thì mở dòng đó ở khung (chuột); hết thì đóng. */
  const keep = (n: ReadonlyMap<string, OrderListItem>) => {
    const [only] = n.keys();
    if (n.size >= 2 || only === undefined || pointer.current !== "mouse") {
      setSelected(n);
      work.close();
      return;
    }
    setSelected(new Map());
    work.open(only);
  };
  /** DataTable báo tập mã mới: giữ phần đã chọn, thêm theo thứ tự dòng tới MAX_SELECT (bỏ chọn thì bỏ ngay).
   * Bỏ chọn cả loạt khi trang dài hơn trần đã có nút "Bỏ chọn" trên thanh chọn. */
  const applySelection = (next: ReadonlySet<string>) => {
    setCapped(false);
    const n = new Map<string, OrderListItem>();
    const cur = selected.size > 0 ? selected : new Map(rows.filter((r) => r.id === peek).map((r) => [r.id, r]));
    for (const [id, o] of cur) if (next.has(id)) n.set(id, o);
    for (const r of rows) {
      if (!next.has(r.id) || n.has(r.id)) continue;
      if (n.size >= MAX_SELECT) {
        setCapped(true);
        break;
      }
      n.set(r.id, r);
    }
    keep(n);
  };
  const chosen = [...selected.values()];
  const toPrint = chosen.filter(printable);
  const toPack = chosen.filter(packable);
  const toPick = chosen.filter((o) => (o.packingStatus ?? "none") === "none");

  const printLabels = async () => {
    setReport(null);
    const r = await write.run(shipIdsOf(toPrint));
    if (r.ok) setLabels({ created: r.data, rows: toPrint });
  };
  const pack = async (to: PackTo, target: readonly OrderListItem[]) => {
    setReport(null);
    const out = await packMany.run(to, target);
    if (out === null) return;
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    setReport(out.report);
    // Đơn không đổi được giữ lại trong phần đã chọn để làm tiếp; đơn đã xong bỏ chọn.
    const left = new Map(selected);
    for (const x of out.items ?? []) if (x.result !== "not_allowed") left.delete(x.orderId);
    keep(left);
    setCapped(false);
  };

  const actions: BulkAction[] = [
    ...(perms.can("fulfillment.print")
      ? [{ label: "In nhãn", count: toPrint.length, onClick: () => void printLabels() }]
      : []),
    ...(perms.can("fulfillment.pack")
      ? [{ label: "Đã đóng gói", count: toPack.length, onClick: () => void pack("packed", toPack) }]
      : []),
    ...(perms.can("fulfillment.print") ? [pickingAction(chosen, warehouseId)] : []),
    ...(perms.can("fulfillment.pack")
      ? [{ label: "Đang đóng gói", count: toPick.length, more: true, onClick: () => void pack("picking", toPick) }]
      : []),
  ];

  const columns: DataColumn<OrderListItem>[] = [
    {
      key: "code",
      header: "Đơn · vận đơn",
      phone: "title",
      cell: (o) => (
        <span className="who-c pk-code">
          <Button
            size="sm"
            variant="text"
            onClick={() => {
              clearSelection();
              work.open(o.id);
            }}
          >
            {o.code}
          </Button>
          <Tip text={trackText(o)}>
            <span className="small muted num">{trackText(o)}</span>
          </Tip>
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
  ];

  return (
    <div className="pk">
      <Stack gap="lg">
        <PageHeader
          guide={PACK_GUIDE}
          title="Đóng gói và in nhãn"
          meta="Vận đơn chờ thu gom của kho bạn có quyền. Bấm mã đơn để làm từng đơn; chọn nhiều dòng để in nhãn, đóng gói cả loạt."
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

          <BulkBar count={chosen.length} noun="đơn" actions={actions} onClear={clearSelection} busy={busy} />
          {labels === null && report === null && write.message !== null && <Notice tone="err">{write.message}</Notice>}
          <BulkReportView
            report={report}
            onOpen={work.open}
            onClose={() => {
              setReport(null);
            }}
          />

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
            <WorkSplit
              open={peek !== null}
              panel={
                peek !== null && (
                  <OrderQuickView
                    key={peek}
                    id={peek}
                    queue={work}
                    where={PACK_FILTER_TEXT[filter]}
                    row={rows.find((o) => o.id === peek)}
                  />
                )
              }
            >
              {/* Bấm chỗ trống trên dòng (trừ ô tích, nút, liên kết) mở khung làm việc như màn Đơn; DataTable chưa có
              onRowClick nên bắt ở khung bọc rồi bấm hộ nút mã đơn của dòng đó. */}
              <div
                onPointerDownCapture={(e) => {
                  pointer.current = e.pointerType;
                }}
                onClick={(e) => {
                  const t = e.target;
                  if (!(t instanceof Element) || t.closest("input, button, a, label, [role='menu']") !== null) return;
                  // Đang chọn bằng chạm: DataTable đã bật/tắt chọn dòng này, không mở khung.
                  if (pointer.current !== "mouse" && selected.size > 0) return;
                  t.closest("tbody tr")?.querySelector<HTMLButtonElement>(".pk-code button")?.click();
                }}
              >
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
                  rowClass={(o) => (o.id === peek ? "is-open" : undefined)}
                  refreshing={busy}
                  selection={{
                    selected: new Set(selected.size > 0 ? selected.keys() : peek === null ? [] : [peek]),
                    onChange: applySelection,
                    rowLabel: (o) => `Chọn ${o.code}`,
                  }}
                  columns={peek === null ? columns : columns.filter((c) => !HIDE_WHEN_OPEN.has(c.key))}
                />
              </div>
              {capped ? (
                <p className="small err-text" role="alert">
                  {`Đã chọn đủ ${String(MAX_SELECT)} dòng, chưa chọn thêm được. Bỏ bớt dòng rồi chọn tiếp.`}
                </p>
              ) : (
                <p className="small muted pk-cap">{`Chọn tối đa ${String(MAX_SELECT)} dòng mỗi lần`}</p>
              )}
            </WorkSplit>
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
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "pack") });
          }}
        />
      )}
    </div>
  );
}
