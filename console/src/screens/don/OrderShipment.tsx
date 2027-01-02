// Khối Vận chuyển của chi tiết đơn: mã vận đơn, trạng thái, phí, hỏi lại hãng, tin mẫu báo SPX hoàn hàng.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { markShipmentReturnMessaged, resendShipment, syncShipment, type Order, type Shipment } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  ErrorBlock,
  LoadingLines,
  Money,
  PERM,
  SHIPMENT_HUE,
  Section,
  StatusBadge,
  formatCount,
  formatDateTime,
} from "../../shared/khung";
import {
  ADDRESS_CHANGE_STATUSES,
  hoursSilent,
  isClosed,
  returnMessageText,
  statusText,
  syncErrorText,
} from "../shipping/shipmentRules";
import { carrierName, serviceName } from "../shipping/quoteRules";
import { AddressWait } from "./AddressWait";
import { failToast } from "./orderActions";
import { RecordLoss, lossText } from "./RecordLoss";
import { afterShipmentWrite, shipmentKey, useCurrentShipment } from "../shipping/useShipment";

export function OrderShipment({ o, can }: { o: Order; can: (p: string) => boolean }) {
  // Không có quyền xem vận đơn thì không có khối này và không hỏi.
  const id = can(PERM.shipmentRead) ? o.currentShipmentId : undefined;
  const q = useCurrentShipment(id);
  if (id === undefined) return null;
  if (q.data !== undefined) return <Body s={q.data} o={o} can={can} />;
  return (
    <Section title="Vận chuyển">
      {q.isError ? <ErrorBlock error={q.error} what="vận đơn" onRetry={() => void q.refetch()} /> : <LoadingLines />}
    </Section>
  );
}

function CreateError({ s }: { s: Shipment }) {
  if (s.createError === undefined) return null;
  return <p className="break-words">Lý do: {s.createError}</p>;
}

function Body({ s, o, can }: { s: Shipment; o: Order; can: (p: string) => boolean }) {
  const qc = useQueryClient();
  const now = useNow();
  const sync = useWriteAction((key, b: { id: string }) =>
    unwrap(syncShipment({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const messaged = useWriteAction((key, b: { id: string }) =>
    unwrap(markShipmentReturnMessaged({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const resend = useWriteAction((key, b: { id: string }) =>
    unwrap(resendShipment({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  // Giữ tin đang ghi: hãng vừa đổi trạng thái thì popup vẫn còn để báo, không tự biến mất.
  const [loss, setLoss] = useState<NonNullable<Shipment["lossReport"]> | null>(null);
  const message = returnMessageText(s, o, "SPX");
  const manual = s.mode === "manual";
  const closed = isClosed(s.status);
  const code = s.trackingCode ?? s.code;
  const syncErr = s.lastSyncError === undefined || s.lastSyncError === "" ? null : syncErrorText(s.lastSyncError);
  const facts: { k: string; v: ReactNode }[] = [{ k: "Thu hộ", v: <Money value={s.codAmount} /> }];
  if (s.fee !== undefined) facts.push({ k: "Phí vận chuyển", v: <Money value={s.fee} /> });
  if (s.weightGrams !== undefined) facts.push({ k: "Cân nặng", v: `${formatCount(s.weightGrams)} g` });
  if (s.options?.inspection === "none") facts.push({ k: "Cho xem hàng", v: "Không" });
  const report = closed ? undefined : s.lossReport;
  const writable = o.readOnly !== true;
  const check = !closed && writable && !manual && (
    <Button
      variant="outline"
      disabled={sync.pending}
      onClick={() =>
        void sync.run({ id: s.id }).then((r) => {
          if (!r.ok) {
            failToast("Chưa hỏi được hãng", r.error);
            return;
          }
          toast.info("Đang hỏi hãng, có kết quả sẽ tự hiện");
          void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
        })
      }
    >
      {sync.pending ? <Spinner /> : <RefreshCw />}
      Kiểm tra với hãng
    </Button>
  );
  return (
    <Section
      title="Vận chuyển"
      aside={
        report === undefined ? (
          <StatusBadge hue={SHIPMENT_HUE[s.status]}>{statusText(s)}</StatusBadge>
        ) : (
          <StatusBadge hue="red">{report.kind === "lost" ? "Hãng báo mất" : "Hãng báo hỏng"}</StatusBadge>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="text-base font-semibold break-all tabular-nums">{code}</div>
            <div className="text-xs text-muted-foreground">
              {[s.accountName ?? s.carrierKey, serviceName(s.carrierKey, s.service)]
                .filter((x) => x !== undefined && x !== "")
                .join(" · ")}
            </div>
          </div>
          {report === undefined && check}
        </div>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {facts.map(({ k, v }) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {report !== undefined && (
          <div className="flex flex-col gap-3 rounded-lg bg-st-red-bg p-3">
            <div>
              <p className="font-semibold text-st-red-fg">{lossText(s, report)}</p>
              <p>
                Đơn chưa khép: tồn và tiền thu hộ còn treo. Liên hệ {carrierName(s.carrierKey, "hãng")} làm hồ sơ bồi
                thường.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {writable && can(PERM.shipmentIncident) && (
                <Button
                  variant="destructive"
                  onClick={() => {
                    setLoss(report);
                  }}
                >
                  Ghi hàng mất/hỏng
                </Button>
              )}
              {check}
            </div>
          </div>
        )}
        {loss !== null && (
          <RecordLoss
            o={o}
            s={s}
            report={loss}
            onClose={() => {
              setLoss(null);
            }}
          />
        )}
        {s.createState === "not_sent" && !closed && (
          <div className="flex flex-col items-start gap-3 rounded-lg bg-st-amber-bg p-3">
            <div className="text-st-amber-fg">
              <p>Hãng chưa nhận đơn này. Gửi lại, hoặc sửa đơn rồi gửi như đơn mới.</p>
              <CreateError s={s} />
              {s.createError?.startsWith("spx_13103") === true && (
                <p>Gửi lại mà vẫn báo trùng mã thì bấm Thao tác → Sửa, lưu rồi gửi: CRM dùng mã mới.</p>
              )}
            </div>
            {writable && can(PERM.shipmentShip) && (
              <Button
                variant="outline"
                disabled={resend.pending}
                onClick={() =>
                  void resend.run({ id: s.id }).then((r) => {
                    afterShipmentWrite(qc, s.id, o.id, r.ok ? r.data : null);
                    if (r.ok) toast.info(`Đang gửi lại đơn ${o.code}, có kết quả sẽ tự hiện`);
                    else failToast(`Chưa gửi lại được đơn ${o.code}`, r.error);
                  })
                }
              >
                {resend.pending && <Spinner />} Gửi lại hãng
              </Button>
            )}
          </div>
        )}
        {s.createState === "unknown" && (
          <div className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
            <p>Chưa rõ hãng đã nhận. CRM đang tự hỏi lại hãng, đừng gửi lại.</p>
            <CreateError s={s} />
          </div>
        )}
        {s.stuckSince !== undefined && !closed && (
          <p className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
            Hãng chưa cập nhật {formatCount(hoursSilent(s, now))} giờ.
          </p>
        )}
        {s.status === "cancel_requested" && (
          <p className="rounded-lg bg-st-orange-bg px-3 py-2 text-st-orange-fg">
            Đang chờ hãng xác nhận hủy. Hàng chưa trả về kho.
          </p>
        )}
        {ADDRESS_CHANGE_STATUSES.includes(s.status) && (
          <AddressWait o={o} shipmentId={s.id} canShip={o.readOnly !== true && can(PERM.shipmentShip)} />
        )}
        {s.returnMessage === "to_message" && (
          <div className="flex flex-col gap-3 rounded-lg bg-st-orange-bg p-3">
            <p className="font-semibold text-st-orange-fg">Nhắn tin này vào nhóm chat với SPX để hoàn hàng</p>
            <p className="break-words">{message}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() =>
                  void navigator.clipboard.writeText(message).then(
                    () => toast.success("Đã sao chép tin"),
                    () => toast.error("Trình duyệt không cho sao chép"),
                  )
                }
              >
                <Copy /> Sao chép tin
              </Button>
              {o.readOnly !== true && can(PERM.shipmentCancel) && (
                <Button
                  variant="outline"
                  disabled={messaged.pending}
                  onClick={() =>
                    void messaged.run({ id: s.id }).then((r) => {
                      if (!r.ok) {
                        failToast("Chưa ghi được là đã nhắn SPX", r.error);
                        return;
                      }
                      afterShipmentWrite(qc, s.id, o.id, r.data);
                      toast.success("Đã ghi là đã nhắn SPX hoàn hàng");
                    })
                  }
                >
                  {messaged.pending && <Spinner />} Đã nhắn SPX
                </Button>
              )}
            </div>
            {messaged.message !== null && <p className="text-destructive">{messaged.message}</p>}
          </div>
        )}
        {s.returnMessage === "messaged" && s.returnMessagedAt !== undefined && (
          <p className="text-muted-foreground">
            {s.returnMessagedByName ?? "Nhân viên"} đã nhắn SPX hoàn hàng, {formatDateTime(s.returnMessagedAt)}.
          </p>
        )}
        {sync.message !== null && <p className="text-destructive">{sync.message}</p>}
        <p className="text-xs text-muted-foreground">
          {manual
            ? "Hãng này không tự báo trạng thái về CRM."
            : s.lastCarrierEventAt === undefined
              ? "Hãng chưa gửi cập nhật nào."
              : `Hãng cập nhật ${formatDateTime(s.lastCarrierEventAt)}`}
          {!manual && syncErr !== null && ` · Lần hỏi gần nhất lỗi: ${syncErr}`}
        </p>
      </div>
    </Section>
  );
}
