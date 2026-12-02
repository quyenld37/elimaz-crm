// Khung chi tiết bên phải của danh sách đơn (Task 564, HV15): xem nhanh một đơn mà không rời danh sách; làm việc đầy
// đủ ở trang chi tiết qua nút "Mở trang đầy đủ".
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import type { Order } from "../../api";
import { Button, InfoList, Money, Notice, PageState, StatusChip } from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { rowChip } from "./labels";
import { ORDER_TOPIC, reloadOrder, useOrder, usePerms } from "./orderData";
import { sendAct } from "./orderActions";
import { nextStep } from "./orderStep";
import { queryKey } from "../../app/queryClient";

export function OrderQuickView({ id }: { id: string }) {
  const q = useOrder(id);
  return (
    <PageState query={q} label="Đang tải đơn" what="tải đơn">
      {(o) => <QuickBody o={o} />}
    </PageState>
  );
}

// D4: một nút chính theo bước của đơn (như trang chi tiết), dùng cùng lệnh xác nhận / duyệt giảm giá đang có.
function QuickBody({ o }: { o: Order }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const act = useWriteAction(sendAct);
  const step = nextStep(o, can);
  const conflict = act.error instanceof ApiError && act.error.code === "version_conflict";
  const run = async () => {
    if (step === null || step.kind === "blocked") return;
    const r = await act.run({ kind: step.kind, id: o.id, version: o.version ?? 0 });
    if (r.ok) {
      reloadOrder(qc, o.id);
      void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    }
  };
  const chip = rowChip({ ...o, label: o.label ?? "new" });
  const a = o.shipAddress;
  const where =
    a === undefined ? "" : [a.line, a.wardName, a.provinceName].filter((x) => x !== undefined && x !== "").join(", ");
  const main = step !== null && step.kind !== "blocked";
  return (
    <div className="stack-sm">
      <p>
        <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
      </p>
      {o.pendingReason === "discount_approval" && (
        <Notice tone="warn">Giảm tay vượt mức của shop, cần Chủ hoặc Quản lý duyệt.</Notice>
      )}
      <InfoList
        items={[
          { label: "Khách", value: o.customer?.fullName ?? "" },
          { label: "Giao tới", value: a === undefined ? "" : `${a.name} · ${displayPhone(a.phone)} · ${where}` },
          { label: "Phụ trách", value: o.careBy?.name ?? "Chưa giao ai" },
          { label: "Thu khách (COD)", value: <Money amount={o.codAmount} /> },
          { label: "Tổng", value: <Money amount={o.grandTotal} /> },
        ]}
      />
      <ul className="stack-sm" aria-label="Sản phẩm của đơn">
        {o.items.map((it) => (
          <li key={it.id} className="small">
            <span className="muted">{it.sku}</span> {it.name} × {it.qty}
          </li>
        ))}
      </ul>
      {conflict ? (
        <Notice tone="err" title="Đơn đã thay đổi, tải lại để xem bản mới.">
          Thao tác chưa được lưu. Mở trang đầy đủ để xem bản mới.
        </Notice>
      ) : (
        act.message !== null && <Notice tone="err">{act.message}</Notice>
      )}
      {step !== null && step.kind !== "blocked" && (
        <Button variant="primary" disabled={act.pending} onClick={() => void run()}>
          {step.text}
        </Button>
      )}
      <Button to={`/don/${o.id}`} variant={main ? "secondary" : "primary"}>
        Mở trang đầy đủ
      </Button>
    </div>
  );
}
