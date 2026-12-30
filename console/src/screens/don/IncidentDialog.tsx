// Popup xử lý một việc của tab Sự cố giao hàng: Ghi kết quả (mất/hỏng, chưa rõ đã tạo, chưa rõ đã hủy) hay Đã xử lý.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleAlert, ExternalLink, PackageX, SearchCheck } from "lucide-react";
import { toast } from "sonner";
import {
  resolveShipmentAnomaly,
  resolveShipmentCancel,
  resolveShipmentCreate,
  type ShipmentReviewItem,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction, type WriteResult } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  failToast,
  formatDateTime,
} from "../../shared/khung";
import { SHIPMENT_TOPIC, useCurrentShipment } from "../shipping/useShipment";
import { incidentOf } from "./incidentRules";
import { ORDER_TOPIC, useOrder } from "./orderData";
import { RecordLoss } from "./RecordLoss";
import { NoteField, ResultDialog } from "./ResultDialog";

interface Props {
  it: ShipmentReviewItem;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}

/** Ghi xong hay lỗi đều đọc lại danh sách, đơn và vận đơn; xong thì báo và đóng. */
function useDone(it: ShipmentReviewItem, onClose: () => void) {
  const qc = useQueryClient();
  return (r: WriteResult<unknown>, text: string) => {
    void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC) });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    if (!r.ok) {
      failToast(`Chưa ghi được cho đơn ${it.orderCode}`, r.error);
      return;
    }
    toast.success(text);
    onClose();
  };
}

export function IncidentDialog(p: Props) {
  switch (incidentOf(p.it).act) {
    case "loss":
      return p.it.orderId === undefined ? <Handled {...p} /> : <Loss {...p} orderId={p.it.orderId} />;
    case "create":
      return <Created {...p} />;
    case "cancel":
      return <Cancelled {...p} />;
    default:
      return <Handled {...p} />;
  }
}

function Loss({ orderId, ...p }: Props & { orderId: string }) {
  const o = useOrder(orderId);
  const s = useCurrentShipment(p.it.shipmentId);
  // Bản vận đơn đang giữ có thể cũ hơn tin của hãng: chưa thấy tin mất/hỏng thì chờ đọc lại xong rồi mới kết luận.
  const stale = s.data?.lossReport === undefined && s.isFetching;
  if (o.data !== undefined && s.data !== undefined && !stale) {
    // Đơn đã chuyển sang vận đơn khác: vận đơn này không còn gì để ghi, chỉ đóng việc.
    if (o.data.currentShipmentId !== p.it.shipmentId || s.data.lossReport === undefined) return <Handled {...p} />;
    return <RecordLoss o={o.data} s={s.data} report={s.data.lossReport} onClose={p.onClose} />;
  }
  const failed = o.isError ? o : s.isError ? s : undefined;
  return (
    <Popup
      icon={PackageX}
      tone="danger"
      title={`Ghi hàng mất/hỏng, đơn ${p.it.orderCode}`}
      text={incidentOf(p.it).title}
      onClose={p.onClose}
    >
      <PopupBody>
        {failed === undefined ? (
          <LoadingLines />
        ) : (
          <ErrorBlock error={failed.error} what="đơn" onRetry={() => void failed.refetch()} />
        )}
      </PopupBody>
    </Popup>
  );
}

/** Phần đầu của popup Ghi kết quả khi chưa rõ hãng đã tạo hay đã hủy. */
function resultHead(it: ShipmentReviewItem) {
  const { carrier, title, todo } = incidentOf(it);
  const head = {
    icon: SearchCheck,
    tone: "warning",
    title: `Ghi kết quả, đơn ${it.orderCode}`,
    text: `${title}. ${todo}.`,
  } as const;
  return { carrier, head };
}

function Created({ it, onClose }: Props) {
  const done = useDone(it, onClose);
  const [code, setCode] = useState("");
  const { carrier, head } = resultHead(it);
  const write = useWriteAction((key, b: { result: "created" | "not_created"; trackingCode?: string; reason: string }) =>
    unwrap(resolveShipmentCreate({ path: { id: it.shipmentId }, body: b, headers: { "Idempotency-Key": key } })),
  );
  return (
    <ResultDialog
      {...head}
      question={`Trên trang ${carrier} có đơn này không?`}
      options={[
        {
          key: "created",
          text: "Đã tạo",
          help: `Tìm thấy đơn trên trang ${carrier}`,
          after: ["Đơn sang Chờ lấy hàng, có mã vận đơn để in"],
          confirm: "Ghi đã tạo",
        },
        {
          key: "not_created",
          text: "Chưa tạo",
          help: `Tìm kỹ mà không có trên trang ${carrier}`,
          after: ["Đơn mở nút Gửi lại hãng ở khối Vận chuyển"],
          confirm: "Ghi chưa tạo",
        },
      ]}
      extra={(k) =>
        k === "created" && (
          <TextField
            id="ma-van-don"
            label="Mã vận đơn"
            placeholder="VD: SPXVN06123456789"
            maxLength={64}
            disabled={write.pending}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
        )
      }
      blocked={(k) => k === "created" && code.trim() === ""}
      notePlaceholder={`VD: Đã hỏi ${carrier}, đơn chưa có`}
      busy={write.pending}
      error={write.message}
      onClose={onClose}
      onConfirm={(result, note) => {
        const found = result === "created";
        void write
          .run({
            result,
            ...(found ? { trackingCode: code.trim() } : {}),
            reason: note === "" ? `Nhân viên đã tra trên trang ${carrier}` : note,
          })
          .then((r) => {
            done(r, found ? `Đơn ${it.orderCode} đã có mã vận đơn` : `Đơn ${it.orderCode} gửi lại hãng được rồi`);
          });
      }}
    />
  );
}

function Cancelled({ it, onClose }: Props) {
  const done = useDone(it, onClose);
  const { carrier, head } = resultHead(it);
  const write = useWriteAction((key, b: { result: "cancelled" | "not_cancelled"; reason: string }) =>
    unwrap(resolveShipmentCancel({ path: { id: it.shipmentId }, body: b, headers: { "Idempotency-Key": key } })),
  );
  return (
    <ResultDialog
      {...head}
      question={`${carrier === "hãng" ? "Hãng" : carrier} đã hủy vận đơn chưa?`}
      options={[
        {
          key: "cancelled",
          text: "Hãng đã hủy",
          help: `Trang ${carrier} ghi vận đơn đã hủy`,
          after: ["Vận đơn sang Đã hủy", "Đơn đang chờ hủy thì hủy luôn, hàng trả lại tồn"],
          confirm: "Ghi đã hủy",
          danger: true,
        },
        {
          key: "not_cancelled",
          text: "Hãng không cho hủy",
          help: "Hàng đã lấy hoặc đang trên đường giao",
          after: ["Vận đơn sang Đang chuyển", "Đơn thôi chờ hủy, tiếp tục giao cho khách"],
          confirm: "Ghi không hủy được",
        },
      ]}
      notePlaceholder={`VD: Đã gọi ${carrier}, hàng ở bưu cục`}
      busy={write.pending}
      error={write.message}
      onClose={onClose}
      onConfirm={(result, note) => {
        void write.run({ result, reason: note === "" ? `Nhân viên đã tra trên trang ${carrier}` : note }).then((r) => {
          done(r, result === "cancelled" ? `Đã ghi hãng hủy đơn ${it.orderCode}` : `Đơn ${it.orderCode} tiếp tục giao`);
        });
      }}
    />
  );
}

function Handled({ it, onOpenOrder, onClose }: Props) {
  const done = useDone(it, onClose);
  const [text, setText] = useState("");
  const { carrier, title, todo } = incidentOf(it);
  const { orderId } = it;
  const write = useWriteAction((key, resolution: string) =>
    unwrap(
      resolveShipmentAnomaly({
        path: { id: it.anomalyId },
        body: { resolution },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  return (
    <Popup
      icon={CircleAlert}
      tone="warning"
      title={`${title}, đơn ${it.orderCode}`}
      text={`Báo lúc ${formatDateTime(it.createdAt)}`}
      busy={write.pending}
      dirty={text !== ""}
      onClose={onClose}
    >
      <PopupBody>
        <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2.5">
          <span className="text-small font-semibold">Cần làm</span>
          <span>{todo}.</span>
          <span className="text-small text-foreground-mid">Đóng việc không đổi đơn, tồn hay tiền.</span>
        </div>
        {orderId !== undefined && (
          <Button
            variant="outline"
            className="self-start max-md:h-11"
            disabled={write.pending}
            onClick={() => {
              onClose();
              onOpenOrder(orderId);
            }}
          >
            <ExternalLink /> Mở đơn
          </Button>
        )}
        <NoteField
          id="da-xu-ly"
          label="Đã xử lý thế nào"
          placeholder={`VD: ${it.carrierKey === "self" ? "Đã tìm thấy, nhập lại kho" : `${carrier === "hãng" ? "Hãng" : carrier} nhận đền, hẹn`} ngày 05/01`}
          value={text}
          disabled={write.pending}
          onChange={setText}
        />
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Đã xử lý"
        busy={write.pending}
        disabled={text.trim() === ""}
        onCancel={onClose}
        onConfirm={() => {
          void write.run(text.trim()).then((r) => {
            done(r, `Đã đóng việc của đơn ${it.orderCode}`);
          });
        }}
      />
    </Popup>
  );
}
