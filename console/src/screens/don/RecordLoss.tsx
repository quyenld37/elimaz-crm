// Popup Ghi hàng mất/hỏng (docs/plan/hang-mat-hong.md): hãng đã báo, nhân viên hỏi hãng rồi ghi hàng có về kho không.
import { PackageX } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordShipmentLoss, type Order, type RecordShipmentLossRequest, type Shipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { failToast, formatCount, formatDateTime, formatMoney } from "../../shared/khung";
import { carrierName } from "../shipping/quoteRules";
import { SHIPMENT_TOPIC, afterShipmentWrite } from "../shipping/useShipment";
import { ResultDialog } from "./ResultDialog";

type Loss = NonNullable<Shipment["lossReport"]>;

/** "SPX báo mất hàng lúc 10:20 30/12". */
export const lossText = (s: Shipment, r: Loss) =>
  `${carrierName(s.carrierKey, "Hãng")} báo ${r.kind === "lost" ? "mất" : "hỏng"} hàng lúc ${formatDateTime(r.reportedAt)}`;

export function RecordLoss({ o, s, report, onClose }: { o: Order; s: Shipment; report: Loss; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction((key, body: RecordShipmentLossRequest) =>
    unwrap(recordShipmentLoss({ path: { id: s.id }, body, headers: { "Idempotency-Key": key } })),
  );
  const carrier = carrierName(s.carrierKey, "hãng");
  const qty = o.items.reduce((n, i) => n + i.qty, 0);
  const cod = s.codAmount > 0 ? `, thôi thu hộ ${formatMoney(s.codAmount)}` : "";
  return (
    <ResultDialog
      icon={PackageX}
      tone="danger"
      title={`Ghi hàng mất/hỏng, đơn ${o.code}`}
      text={lossText(s, report)}
      question="Hàng có về kho không?"
      options={[
        {
          key: "lost",
          text: "Không về kho",
          help: "Hãng làm mất, hoặc hỏng và hãng giữ lại",
          after: [
            `${formatCount(qty)} sản phẩm ghi thất lạc, trừ khỏi tồn`,
            `Đơn sang Đã hoàn${cod}`,
            "Khách đã trả trước thì đơn vào Cần hoàn tiền",
          ],
          confirm: "Ghi mất hàng",
          danger: true,
        },
        {
          key: "returning",
          text: "Có về kho",
          help: "Hãng trả lại hàng hỏng hoặc tìm thấy hàng",
          after: [
            `Đơn sang Đang hoàn${cod}`,
            "Hàng về thì bấm Nhận hàng hoàn, đếm tốt, hỏng, thiếu",
            "Tồn chỉ đổi khi kho nhận hàng",
          ],
          confirm: "Chờ hàng về kho",
        },
      ]}
      notePlaceholder={`VD: ${carrier} hẹn trả lời hồ sơ ngày 05/01`}
      busy={write.pending}
      error={write.message}
      onClose={onClose}
      onConfirm={(outcome, note) => {
        void write.run({ outcome, ...(note === "" ? {} : { note }) }).then((r) => {
          // Lỗi cũng đọc lại: hãng vừa báo khác, hay người khác vừa ghi.
          afterShipmentWrite(qc, s.id, o.id, r.ok ? r.data : null);
          void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC) });
          if (!r.ok) {
            failToast(`Chưa ghi được hàng mất/hỏng của đơn ${o.code}`, r.error);
            return;
          }
          if (outcome === "lost") void qc.invalidateQueries({ queryKey: queryKey("catalog.changed") });
          toast.success(outcome === "lost" ? `Đã ghi mất hàng, đơn ${o.code}` : `Đơn ${o.code} đang chờ hàng về kho`);
          onClose();
        });
      }}
    />
  );
}
