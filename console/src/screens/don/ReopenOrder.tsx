// Mở lại đơn đã hủy (plan 7b): giữ hàng lại từ kho, dùng lại mã giảm giá. Hết hàng thì nói món nào còn bao nhiêu; mã
// không dùng được nữa thì cho bỏ mã rồi mở lại.
import { useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { Order } from "../../api";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Popup, PopupBody, PopupError, PopupFooter, isConflict } from "../../shared/khung";
import { couponReasonText } from "../len-don/orderRules";
import { TEXT_CONFLICT, failToast } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { OrderBrief } from "./OrderBrief";
import { reopenOrder } from "./pendingApi";

/** Câu lỗi khi mở lại: hết hàng gọi đúng tên món. */
export function reopenError(o: Pick<Order, "items">, e: unknown): string | null {
  if (isConflict(e)) return TEXT_CONFLICT;
  if (!(e instanceof ApiError)) return null;
  if (e.code === "out_of_stock" || e.code === "insufficient_stock") {
    const it = o.items.find((x) => x.variantId === e.details.variantId);
    const left = typeof e.details.available === "number" ? e.details.available : 0;
    return `${it?.name ?? "Một sản phẩm"} chỉ còn ${String(left)}, đơn cần ${String(it?.qty ?? "nhiều hơn")}. Bấm Sửa để đổi sản phẩm hoặc số lượng.`;
  }
  if (e.code === "coupon_rejected") {
    const { reason } = e.details;
    return `${couponReasonText(typeof reason === "string" ? reason : undefined)}. Bỏ mã thì khách trả thêm phần đã giảm.`;
  }
  return null;
}

export function ReopenOrder({ o, onDone, onClose }: { o: Order; onDone: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction(reopenOrder);
  const coupon = write.error instanceof ApiError && write.error.code === "coupon_rejected";
  const submit = async () => {
    const r = await write.run({ id: o.id, version: o.version ?? 0, dropCoupon: coupon });
    if (!r.ok) {
      failToast(`Chưa mở lại được đơn ${o.code}`, reopenError(o, r.error) ?? r.error);
      if (isConflict(r.error)) reloadOrder(qc, o.id);
      return;
    }
    await qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    toast.success(`Đã mở lại đơn ${o.code}`);
    onDone();
  };
  return (
    <Popup
      icon={RotateCcw}
      title={`Mở lại đơn ${o.code}`}
      text="Đơn đã hủy quay về Đã xác nhận"
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        <OrderBrief o={o} />
        <ul className="flex list-disc flex-col gap-1 rounded-lg bg-muted py-2.5 pr-3 pl-7 text-small">
          <li>Hàng của đơn được giữ lại từ kho</li>
          {o.couponCode !== undefined && <li>Dùng lại mã giảm giá {o.couponCode}</li>}
        </ul>
        {write.error !== null && <PopupError>{reopenError(o, write.error) ?? write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={coupon ? "Bỏ mã và mở lại" : "Mở lại đơn"}
        icon={RotateCcw}
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
