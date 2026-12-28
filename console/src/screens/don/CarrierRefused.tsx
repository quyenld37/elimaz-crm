// Dòng báo hãng từ chối tạo vận đơn: lệnh gửi chạy nền, hãng từ chối thì đơn mất vận đơn và về Xác nhận, không có dòng này
// thì nhân viên tưởng đã gửi xong.
import type { Order } from "../../api";
import { formatDateTime } from "../../shared/khung";
import { useLatestShipment } from "../shipping/useShipment";

/** `canRead`: quyền xem vận đơn; không có thì không hỏi. */
export function CarrierRefused({ o, canRead }: { o: Order; canRead: boolean }) {
  const on = canRead && o.status === "confirmed" && o.currentShipmentId === undefined;
  const last = useLatestShipment(o.id, on).data;
  if (!on || last?.cancelKind !== "create_rejected") return null;
  return (
    <div role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
      <p className="font-semibold">
        {last.accountName ?? "Hãng"} từ chối nhận đơn, đơn chưa được gửi. Sửa rồi gửi lại.
      </p>
      <p className="break-words">
        {last.createError === undefined ? "Hãng không nói lý do." : `Lý do hãng báo: ${last.createError}`}
        {last.lastStatusAt !== undefined && ` · ${formatDateTime(last.lastStatusAt)}`}
      </p>
    </div>
  );
}
