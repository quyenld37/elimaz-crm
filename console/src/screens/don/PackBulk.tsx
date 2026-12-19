// Nhóm Đóng gói của danh sách đơn và trang Đóng gói riêng (Task 719, G1–G7; logic chuyển từ OrderList, bulkPack,
// ShipmentsToPackPage cũ). Ba bước theo thứ tự làm: Chưa gửi hãng (Gửi SPX) → Chờ đóng gói (In nhãn, Đã đóng gói, In
// phiếu nhặt) → Chờ hãng lấy (In lại nhãn, In phiếu nhặt); việc phụ (Giao cho…, Hủy vận đơn) ở ⋯. Ô kho mặc định "Mọi
// kho", nhớ trên máy (G4); trần 200 đơn mỗi lần (G5, maxItems của in nhãn, phiếu nhặt, đóng gói). Nút theo quyền riêng
// (G7): fulfillment.ship, .print, .pack, .cancel; máy chủ vẫn kiểm từng đơn.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import {
  cancelShipment,
  createLabelBatch,
  listWarehouses,
  setPackingStatus,
  type LabelBatchCreated,
  type OrderListItem,
  type OrderPackStep,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BulkBar, BulkResult, ConfirmDialog, useDevicePref, type BulkItem, type BulkSkip } from "../../shared/khung";
import { LabelBatchDialog } from "../warehouse/LabelBatchDialog";
import { MAX_SELECT, PACK_TEXT, noCarrierLabel } from "../warehouse/warehouseRules";
import { BulkShipDialog } from "./BulkShipDialog";
import { bulkReason, packable, sendable, skippedText, waitsPickup } from "./listRules";
import { ORDER_TOPIC } from "./orderData";

const KHO_KEY = "crm.don.kho";
const DENIED = "Không còn chờ thu gom hoặc ngoài kho bạn được giao.";

const shipIdsOf = (rows: readonly OrderListItem[]) =>
  rows.flatMap((o) => (o.shipment?.id === undefined ? [] : [o.shipment.id]));
/** In lại nhãn được cả khi đã đóng gói; tự giao, nhập tay không có nhãn hãng. */
const printable = (o: OrderListItem) => waitsPickup(o) && o.shipment?.id !== undefined && !noCarrierLabel(o);

/** Đường trang in Phiếu nhặt hàng của các vận đơn đã chọn (mở ở tab mới). */
export function pickingListPath(shipmentIds: readonly string[], warehouseId: string): string {
  const q = new URLSearchParams();
  for (const id of shipmentIds) q.append("shipmentIds", id);
  if (warehouseId !== "") q.set("warehouseId", warehouseId);
  return `/warehouse/picking-list?${q.toString()}`;
}

/** Ô kho của nhóm Đóng gói: "" là mọi kho. Thiếu inventory.read thì không đọc được danh sách kho (ô ẩn). */
export function usePackScope(enabled: boolean) {
  const [warehouseId, set] = useDevicePref(KHO_KEY);
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled,
    queryFn: () => unwrap(listWarehouses()),
  });
  // Kho đã nhớ mà không còn trong danh sách (bị xóa, mất quyền): về "Mọi kho".
  const known = warehouseId === "" || (warehouses.data ?? []).some((w) => w.id === warehouseId);
  const id = enabled && (known || warehouses.isPending) ? warehouseId : "";
  return {
    warehouseId: id,
    setWarehouseId: set,
    warehouses: warehouses.data ?? [],
    query: id === "" ? {} : { warehouseId: id },
  };
}

export function PackHead({ scope }: { scope: ReturnType<typeof usePackScope> }) {
  if (scope.warehouses.length === 0) return null;
  return (
    <Select
      value={scope.warehouseId === "" ? "all" : scope.warehouseId}
      onValueChange={(v) => {
        scope.setWarehouseId(v === "all" ? "" : v);
      }}
    >
      <SelectTrigger size="sm" className="w-44" aria-label="Kho">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Mọi kho</SelectItem>
        {scope.warehouses.map((w) => (
          <SelectItem key={w.id} value={w.id}>
            {w.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface Report {
  done: string;
  count: number;
  failed: BulkSkip[];
  pending?: BulkItem[];
}

export function PackBulk({
  step,
  chosen,
  warehouseId,
  perms,
  onClear,
  onDone,
  onAssign,
  onOpen,
}: {
  step: OrderPackStep;
  chosen: readonly OrderListItem[];
  warehouseId: string;
  perms: { can: (p: string) => boolean };
  onClear: () => void;
  /** Đơn đã làm xong (bỏ khỏi phần đã chọn). */
  onDone: (gone: ReadonlySet<string>) => void;
  /** Mở hộp Giao cho… của danh sách; không có khi thiếu quyền order.update. */
  onAssign?: () => void;
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [report, setReport] = useState<Report | null>(null);
  const [shipping, setShipping] = useState(false);
  const [packAsk, setPackAsk] = useState(false);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [printed, setPrinted] = useState<{ created: LabelBatchCreated; rows: OrderListItem[] } | null>(null);
  const over = chosen.length > MAX_SELECT;
  const toSend = chosen.filter(sendable);
  const toPrint = chosen.filter(printable);
  const toPack = chosen.filter(packable);
  const toCancel = chosen.filter(waitsPickup);
  const withShipment = chosen.filter((o) => o.shipment?.id !== undefined);
  const reload = () => void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });

  const print = useWriteAction((key: string, shipmentIds: string[]) =>
    unwrap(createLabelBatch({ body: { shipmentIds }, headers: { "Idempotency-Key": key } })),
  );
  const pack = useWriteAction((k: string, a: { orderIds: string[] }) =>
    unwrap(setPackingStatus({ body: { ...a, to: "packed" }, headers: { "Idempotency-Key": k } })),
  );
  const cancel = useWriteAction((key: string, b: { id: string; reason: string }) =>
    unwrap(cancelShipment({ path: { id: b.id }, body: { reason: b.reason }, headers: { "Idempotency-Key": key } })),
  );

  async function runPrint() {
    setReport(null);
    const r = await print.run(shipIdsOf(toPrint));
    if (r.ok) setPrinted({ created: r.data, rows: toPrint });
    else setReport({ done: "Đã in", count: 0, failed: [{ id: "in", code: "In nhãn", reason: errorMessage(r.error) }] });
  }

  async function runPack() {
    setPackAsk(false);
    setReport(null);
    const r = await pack.run({ orderIds: toPack.map((o) => o.id) });
    if (!r.ok) {
      setReport({
        done: "Đã đánh dấu",
        count: 0,
        failed: [{ id: "pack", code: "Đóng gói", reason: errorMessage(r.error) }],
      });
      return;
    }
    const byId = new Map(toPack.map((o) => [o.id, o]));
    const failed = r.data.items.flatMap((x): BulkSkip[] => {
      const code = byId.get(x.orderId)?.code ?? x.orderId;
      if (x.result === "not_allowed") return [{ id: x.orderId, code, reason: DENIED }];
      if (x.result !== "already_further") return [];
      const st = byId.get(x.orderId)?.packingStatus;
      return [
        { id: x.orderId, code, reason: `Đã ở bước sau${st === undefined ? "" : ` (${PACK_TEXT[st]})`}, không đổi.` },
      ];
    });
    const done = r.data.items.filter((x) => x.result === "updated").length;
    onDone(new Set(r.data.items.filter((x) => x.result !== "not_allowed").map((x) => x.orderId)));
    setReport({ done: "Đã đánh dấu đã đóng gói", count: done, failed });
    reload();
  }

  async function runCancel(reason: string) {
    setBusy(true);
    setReport(null);
    let done = 0;
    let asked = 0;
    const failed: BulkSkip[] = [];
    const gone = new Set<string>();
    for (const o of toCancel) {
      const sid = o.shipment?.id;
      if (sid === undefined) continue;
      const r = await cancel.run({ id: sid, reason });
      if (r.ok) {
        // Hãng xác nhận ngay → đã hủy; còn lại là yêu cầu hủy chờ hãng (SPX tay, gọi hãng chạy nền).
        if (r.data.status === "cancelled") done += 1;
        else asked += 1;
        gone.add(o.id);
      } else failed.push({ id: o.id, code: o.code, reason: bulkReason(r.error) });
    }
    setBusy(false);
    setCancelAsk(false);
    onDone(gone);
    setReport({
      done:
        asked > 0
          ? `Đã gửi yêu cầu hủy ${String(asked)} vận đơn, chờ hãng xác nhận rồi đơn mới về "Chưa gửi hãng". Đã hủy`
          : `Đơn về "Chưa gửi hãng" để gửi lại. Đã hủy`,
      count: done,
      failed,
    });
    reload();
  }

  const picking = perms.can("fulfillment.print") && (
    <Button
      size="sm"
      variant="outline"
      disabled={withShipment.length === 0 || over}
      onClick={() => {
        window.open(pickingListPath(shipIdsOf(withShipment), warehouseId), "_blank", "noopener");
      }}
    >
      In phiếu nhặt {withShipment.length}/{chosen.length}
    </Button>
  );
  const more = (onAssign !== undefined || (step !== "to_send" && perms.can("fulfillment.cancel"))) && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label="Thêm việc cho đơn đã chọn">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onAssign !== undefined && <DropdownMenuItem onSelect={onAssign}>Giao cho…</DropdownMenuItem>}
        {step !== "to_send" && perms.can("fulfillment.cancel") && (
          <DropdownMenuItem
            variant="destructive"
            disabled={toCancel.length === 0}
            onSelect={() => {
              setCancelAsk(true);
            }}
          >
            Hủy vận đơn {toCancel.length}/{chosen.length}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const note = over
    ? `Tối đa ${String(MAX_SELECT)} đơn mỗi lần, bỏ bớt rồi làm.`
    : step === "to_send"
      ? skippedText(chosen.filter((o) => !sendable(o)))
      : undefined;
  const codes = toCancel
    .slice(0, 3)
    .map((o) => o.code)
    .join(", ");
  return (
    <>
      <BulkBar count={chosen.length} noun="đơn" onClear={onClear} note={note}>
        {step === "to_send" && perms.can("fulfillment.ship") && (
          <Button
            size="sm"
            disabled={toSend.length === 0 || over}
            onClick={() => {
              setReport(null);
              setShipping(true);
            }}
          >
            Gửi SPX {toSend.length}/{chosen.length}
          </Button>
        )}
        {step !== "to_send" && perms.can("fulfillment.print") && (
          <Button
            size="sm"
            variant={step === "to_pack" ? "outline" : "default"}
            disabled={toPrint.length === 0 || over || print.pending}
            onClick={() => void runPrint()}
          >
            {step === "to_pack" ? "In nhãn" : "In lại nhãn"} {toPrint.length}/{chosen.length}
          </Button>
        )}
        {step === "to_pack" && perms.can("fulfillment.pack") && (
          <Button
            size="sm"
            disabled={toPack.length === 0 || over || pack.pending}
            onClick={() => {
              if (toPack.length > 1) setPackAsk(true);
              else void runPack();
            }}
          >
            Đã đóng gói {toPack.length}/{chosen.length}
          </Button>
        )}
        {step !== "to_send" && picking}
        {more}
      </BulkBar>
      {report !== null && (
        <BulkResult
          done={report.done}
          noun="đơn"
          doneCount={report.count}
          failed={report.failed}
          pending={report.pending}
          onOpen={onOpen}
          onClose={() => {
            setReport(null);
          }}
        />
      )}
      {shipping && (
        <BulkShipDialog
          rows={toSend}
          skippedText={skippedText(chosen.filter((o) => !sendable(o)))}
          onClose={() => {
            setShipping(false);
          }}
          onDone={(r) => {
            setShipping(false);
            onDone(new Set(r.sent));
            setReport({ done: "Đã gửi SPX", count: r.sent.length, failed: r.failed, pending: r.pending });
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={packAsk}
        onOpenChange={setPackAsk}
        title={`Đánh dấu ${String(toPack.length)} đơn đã đóng gói?`}
        text="Đơn đã đóng gói không lùi về bước trước được."
        confirmLabel={`Đánh dấu ${String(toPack.length)} đơn`}
        cancelLabel="Thôi"
        busy={pack.pending}
        onConfirm={() => void runPack()}
      />
      <ConfirmDialog
        open={cancelAsk}
        onOpenChange={setCancelAsk}
        title={`Hủy ${String(toCancel.length)} vận đơn?`}
        text={`${codes}${toCancel.length > 3 ? "…" : ""}. Hãng xác nhận hủy thì đơn về "Chưa gửi hãng" để gửi lại. SPX không thu phí hủy.`}
        confirmLabel="Hủy vận đơn"
        cancelLabel="Thôi"
        danger
        busy={busy}
        reason={{ label: "Lý do", placeholder: "Ví dụ: gửi nhầm địa chỉ", required: true }}
        onConfirm={(reason) => void runCancel(reason)}
      />
      {printed !== null && (
        <LabelBatchDialog
          created={printed.created}
          rows={printed.rows}
          canReadAccounts={perms.can("fulfillment.carrier_accounts.read")}
          onClose={() => {
            setPrinted(null);
          }}
        />
      )}
    </>
  );
}
