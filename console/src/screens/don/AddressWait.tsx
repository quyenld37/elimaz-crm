// Dòng "đổi địa chỉ đang chờ hãng" của khối Vận chuyển. Địa chỉ trên đơn chỉ đổi khi hãng nhận; hãng không nối CRM thì
// nhân viên gọi hãng rồi ghi kết quả ở đây.
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { resolveAddressChange, type AddressChange, type Order, type ResolveAddressChangeRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { afterShipmentWrite, addressChangeKey, useOpenAddressChange } from "../shipping/useShipment";
import { failToast } from "./orderActions";

type Result = ResolveAddressChangeRequest["result"];

/** Yêu cầu nhân viên ghi được kết quả; khớp address.Resolvable ở máy chủ. */
const byHand = (c: AddressChange) => (c.status === "pending" ? c.mode === "manual" : true);

export function AddressWait({ o, shipmentId, canShip }: { o: Order; shipmentId: string; canShip: boolean }) {
  const qc = useQueryClient();
  const c = useOpenAddressChange(shipmentId).data;
  const write = useWriteAction((key, b: { id: string; result: Result }) =>
    unwrap(
      resolveAddressChange({ path: { id: b.id }, body: { result: b.result }, headers: { "Idempotency-Key": key } }),
    ),
  );
  if (c === undefined || c === null) return null;
  const save = async (result: Result) => {
    const r = await write.run({ id: c.id, result });
    void qc.invalidateQueries({ queryKey: addressChangeKey(shipmentId) });
    if (!r.ok) {
      failToast("Chưa ghi được kết quả đổi địa chỉ", r.error);
      return;
    }
    afterShipmentWrite(qc, shipmentId, o.id, null);
    toast.success(result === "confirmed" ? "Đã đổi địa chỉ trên đơn" : "Giữ địa chỉ cũ trên đơn");
  };
  return (
    <div className="flex flex-col gap-3 rounded-lg bg-st-orange-bg p-3">
      <p className="font-semibold text-st-orange-fg">Khách đổi địa chỉ nhận. Địa chỉ trên đơn chưa đổi.</p>
      <p>{byHand(c) ? "Gọi hãng báo địa chỉ mới, rồi ghi hãng trả lời thế nào." : "Đang chờ hãng trả lời."}</p>
      {byHand(c) && canShip && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={write.pending} onClick={() => void save("confirmed")}>
            {write.pending && <Spinner />} Hãng đã đổi
          </Button>
          <Button variant="outline" disabled={write.pending} onClick={() => void save("rejected")}>
            Hãng không đổi
          </Button>
        </div>
      )}
    </div>
  );
}
