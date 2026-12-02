// Băng "Chờ hoàn — nhắn nhóm hãng" trên thẻ vận đơn (Task 630; hãng không có API cho khách hủy khi hàng đang đi, như
// SPX): nội dung tin chép sẵn (mã vận đơn của hãng, mã đơn, lý do), nút "Chép nội dung", nút "Đã nhắn <hãng>"
// (markShipmentReturnMessaged: ghi người, lúc; đóng việc nhắc ở "Cần xem"), chỉ khi hàng còn đang đi. Đã nhắn: ai,
// lúc nào. Máy chủ kiểm quyền,
// trạng thái; ở đây chỉ vẽ.
import { useQueryClient } from "@tanstack/react-query";
import { markShipmentReturnMessaged, type Order, type Shipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { shortTime } from "../../app/time";
import { Button, toast } from "../../ui";
import { reloadOrder } from "../don/orderData";
import { shipmentCarrier } from "./CancelDialog";
import { Act } from "./CreateStateBanner";
import { returnMessageText } from "./shipmentRules";
import { shipmentKey } from "./useShipment";

/** Trạng thái vận đơn mà máy chủ nhận "Đã nhắn" (MarkReturnMessaged: đang chuyển, giao thất bại). */
const RETURN_MESSAGE_STATUSES: readonly Shipment["status"][] = ["shipping", "delivery_failed"];

/** Câu của băng "Đã nhắn" theo trạng thái thật của vận đơn (Task 633); delivered: hãng vẫn giao, cảnh báo. */
function messagedLine(s: Shipment, carrier: string, at: string, who: string): { text: string; err: boolean } {
  const head = `Đã nhắn ${carrier}${at}${who}`;
  switch (s.status) {
    case "delivered":
      return { text: `${carrier} đã giao dù đã yêu cầu hoàn — xem Cần xem.`, err: true };
    case "returned":
      return { text: `${head} — hàng đã về kho.`, err: false };
    case "returning":
      return { text: `${head} — ${carrier} đang chuyển hoàn, kho nhận hàng khi hàng về.`, err: false };
    default:
      return { text: `${head} — chờ hãng chuyển hoàn, kho nhận hàng khi hàng về.`, err: false };
  }
}

/** Chép text vào clipboard; trình duyệt không cho (trang không an toàn) thì báo bằng toast, không ném. */
function copyText(text: string) {
  const fail = () => {
    toast("Trình duyệt không cho chép — chọn và chép nội dung tin bằng tay", { tone: "err" });
  };
  try {
    navigator.clipboard.writeText(text).then(() => {
      toast("Đã chép nội dung tin");
    }, fail);
  } catch {
    fail(); // trang không an toàn: navigator.clipboard không có
  }
}

/** Băng chờ hoàn / đã nhắn của vận đơn s (đơn o); why khác null: nút "Đã nhắn" mờ kèm lý do. */
export function ReturnMessageBox({ s, order: o, why }: { s: Shipment; order: Order; why: string | null }) {
  const qc = useQueryClient();
  const mark = useWriteAction((key, id: string) =>
    unwrap(markShipmentReturnMessaged({ path: { id }, headers: { "Idempotency-Key": key } })),
  );
  const waiting = s.returnMessage === "to_message";
  // Chờ nhắn chỉ còn ý nghĩa khi hàng còn đang đi: hãng đã chuyển hoàn hay đã giao thì máy chủ đã đóng việc nhắc và từ
  // chối "Đã nhắn" (409) — không vẽ băng.
  if (s.returnMessage === undefined || (waiting && !RETURN_MESSAGE_STATUSES.includes(s.status))) return null;
  const carrier = shipmentCarrier(s);
  const text = returnMessageText(s, o, carrier);
  const who = s.returnMessagedByName === undefined ? "" : ` (${s.returnMessagedByName})`;
  const at = s.returnMessagedAt === undefined ? "" : ` lúc ${shortTime(s.returnMessagedAt)}`;
  const line = waiting ? null : messagedLine(s, carrier, at, who);
  return (
    <div className={`box small ${waiting || line?.err === true ? "box-err" : "box-soft"}`}>
      {waiting ? (
        <b>{`Chờ hoàn — nhắn nhóm chung với ${carrier} yêu cầu hoàn đơn ${s.trackingCode ?? s.code}, rồi bấm "Đã nhắn".`}</b>
      ) : (
        <b>{line?.text}</b>
      )}
      <p className="wrap-any">{text}</p>
      {mark.message !== null && <p className="reason">{mark.message}</p>}
      <div className="row">
        <Button
          onClick={() => {
            copyText(text);
          }}
        >
          Chép nội dung
        </Button>
        {waiting && (
          <Act reason={why}>
            <Button
              variant="primary"
              loading={mark.pending}
              disabled={why !== null}
              onClick={() => {
                void mark.run(s.id).then((r) => {
                  if (!r.ok) return;
                  qc.setQueryData(shipmentKey(s.id), r.data);
                  void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
                  reloadOrder(qc, o.id);
                });
              }}
            >
              {`Đã nhắn ${carrier}`}
            </Button>
          </Act>
        )}
      </div>
    </div>
  );
}
