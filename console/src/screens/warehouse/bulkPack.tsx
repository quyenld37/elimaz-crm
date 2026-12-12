// Phần chọn nhiều dùng chung của màn Đơn và Kho › Đóng gói (Task 690, gộp từ OrderList của Task 684; mockup
// docs/mockups/ux-1212 c-dong-goi, d-kho-dong-goi): đánh dấu đóng gói nhiều đơn (Đã đóng gói nhiều đơn thì hỏi lại,
// chủ shop 12/12; máy chủ chỉ cho đi tới và trả kết quả từng đơn), việc ⋯ "In phiếu nhặt", khung kết quả.
// Hai màn cùng luật nên cùng lý do thay đổi; luật chọn dòng nào làm được vẫn ở từng màn.
import { setPackingStatus, type OrderListItem, type PackingResult } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { BulkResult, confirm, type BulkAction, type BulkProblem } from "../../ui";
import { PACK_TEXT, type PackTo } from "./warehouseRules";

export interface BulkReport {
  /** Câu phần đã xong ("Đã xác nhận 2 đơn."); null khi không đơn nào xong. */
  done: string | null;
  problems: BulkProblem[];
}

const DENIED = "Không còn chờ thu gom hoặc ngoài kho bạn được giao.";

export const shipIdsOf = (rows: readonly OrderListItem[]) =>
  rows.flatMap((o) => (o.shipment?.id === undefined ? [] : [o.shipment.id]));

/** Đường trang in phiếu nhặt của các vận đơn đã chọn (mở ở tab mới). */
export function pickingListPath(shipmentIds: readonly string[], warehouseId: string): string {
  const q = new URLSearchParams();
  for (const id of shipmentIds) q.append("shipmentIds", id);
  if (warehouseId !== "") q.set("warehouseId", warehouseId);
  return `/warehouse/picking-list?${q.toString()}`;
}

/** Việc ⋯ "In phiếu nhặt" của thanh chọn nhiều: các đơn đã có vận đơn; warehouseId rỗng khi màn không theo kho. */
export function pickingAction(rows: readonly OrderListItem[], warehouseId: string): BulkAction {
  const withShipment = rows.filter((o) => o.shipment?.id !== undefined);
  return {
    label: "In phiếu nhặt",
    count: withShipment.length,
    more: true,
    onClick: () => {
      window.open(pickingListPath(shipIdsOf(withShipment), warehouseId), "_blank", "noopener");
    },
  };
}

/** Kết quả một lần đánh dấu: câu cho khung kết quả, và kết quả từng đơn (null khi lỗi cả lần) để màn bỏ chọn. */
export interface PackOutcome {
  report: BulkReport;
  items: readonly PackingResult[] | null;
}

/**
 * Đánh dấu đóng gói các đơn `target`. "Đã đóng gói" nhiều đơn thì hỏi lại trước (Thôi: trả null, không gửi gì); một
 * đơn và "Đang đóng gói" chạy luôn. Đơn máy chủ từ chối hay đã ở bước sau được kể trong khung kết quả kèm lý do.
 */
export function usePackMany() {
  const write = useWriteAction((k: string, a: { orderIds: string[]; to: PackTo }) =>
    unwrap(setPackingStatus({ body: a, headers: { "Idempotency-Key": k } })),
  );
  const run = async (to: PackTo, target: readonly OrderListItem[]): Promise<PackOutcome | null> => {
    const n = String(target.length);
    if (to === "packed" && target.length > 1) {
      const ok = await confirm({
        title: `Đánh dấu ${n} đơn đã đóng gói?`,
        body: "Đơn đã đóng gói không lùi về bước trước được.",
        confirmLabel: `Đánh dấu ${n} đơn`,
        cancelLabel: "Thôi",
      });
      if (!ok) return null;
    }
    const r = await write.run({ orderIds: target.map((o) => o.id), to });
    if (!r.ok) {
      const general = { key: "pack", code: "Đóng gói", reason: errorMessage(r.error), general: true };
      return { report: { done: null, problems: [general] }, items: null };
    }
    const byId = new Map(target.map((o) => [o.id, o]));
    const codeOf = (id: string) => byId.get(id)?.code ?? id;
    const updated = r.data.items.filter((x) => x.result === "updated").length;
    const problems = r.data.items.flatMap((x): BulkProblem[] => {
      if (x.result === "not_allowed") return [{ key: x.orderId, code: codeOf(x.orderId), reason: DENIED }];
      if (x.result !== "already_further") return [];
      const st = byId.get(x.orderId)?.packingStatus;
      const now = st === undefined ? "" : ` (${PACK_TEXT[st]})`;
      return [{ key: x.orderId, code: codeOf(x.orderId), reason: `Đã ở bước sau${now}, không đổi.` }];
    });
    const done = updated > 0 ? `Đã đánh dấu ${String(updated)} đơn ${PACK_TEXT[to].toLowerCase()}.` : null;
    return { report: { done, problems }, items: r.data.items };
  };
  return { run, pending: write.pending };
}

/** Khung kết quả của thanh chọn nhiều (null: không hiện); mã đơn bấm mở khung làm việc. */
export function BulkReportView({
  report,
  onOpen,
  onClose,
}: {
  report: BulkReport | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  if (report === null) return null;
  return <BulkResult done={report.done} noun="đơn" problems={report.problems} onOpen={onOpen} onClose={onClose} />;
}
