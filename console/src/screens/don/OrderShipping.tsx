// Khối Vận chuyển của khung chi tiết đơn (Task 719 phần 2; logic chuyển từ ShippingPanel, ShipmentCard cũ; HV12–HV16).
// Mẫu đã chốt không vẽ khối này: theo kiểu Section của mẫu.
// - Đơn đã xác nhận, chưa có vận đơn: "Gửi hãng" mở hộp gửi SPX của danh sách (BulkShipDialog) cho riêng đơn này.
// - Có vận đơn: hãng, mã hãng, trạng thái, lần cập nhật cuối, băng kẹt, băng đang yêu cầu hủy, phí, cân nặng, thu hộ;
//   "Đồng bộ lại" (vận đơn nối API, chưa kết thúc), "In nhãn" (trang Đóng gói), "Hủy vận đơn" khi còn chờ thu gom
//   (fulfillment.cancel, lý do bắt buộc). Máy chủ vẫn kiểm quyền theo kho.
// shortcut: đổi địa chỉ, giao một phần, đảo Thành công, cập nhật tay, yêu cầu hoàn, khung COD chưa chuyển sang; làm
// khi chủ shop cần (ghi ở "Việc phát hiện thêm" của task 719).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { cancelShipment, syncShipment, type Order, type Shipment, type ShipmentStatus } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { shortTime } from "../../app/time";
import { Button } from "@/components/ui/button";
import { Code, ConfirmDialog, LoadingLines, Money, OneLine, Section, StatusBadge, type Hue } from "../../shared/khung";
import { hoursSilent, isClosed, statusText, syncErrorText } from "../shipping/shipmentRules";
import { afterShipmentWrite, shipmentKey, useCurrentShipment } from "../shipping/useShipment";
import { BulkShipDialog, TEXT_UNSURE } from "./BulkShipDialog";
import { reloadOrder } from "./orderData";

const HUE: Readonly<Record<ShipmentStatus, Hue>> = {
  creating: "gray",
  awaiting_pickup: "amber",
  shipping: "blue",
  delivery_failed: "red",
  delivered: "green",
  returning: "orange",
  returned: "gray",
  cancel_requested: "red",
  cancelled: "gray",
};

export function ShippingBlock({ o, can }: { o: Order; can: (p: string) => boolean }) {
  const qc = useQueryClient();
  const [sending, setSending] = useState(false);
  // Lần gửi vừa rồi không thành: lý do của hãng hoặc "chưa rõ kết quả" (không tự gửi lại).
  const [problem, setProblem] = useState<string | null>(null);
  const id = o.currentShipmentId;
  if (id !== undefined) return <ShipmentView id={id} o={o} can={can} />;
  if (o.status !== "confirmed" || !can("fulfillment.ship")) return null;
  return (
    <Section title="Vận chuyển">
      <div className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">Chưa gửi hãng.</span>
        <Button
          size="sm"
          className="ml-auto"
          onClick={() => {
            setProblem(null);
            setSending(true);
          }}
        >
          Gửi hãng
        </Button>
      </div>
      {problem !== null && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {sending && (
        <BulkShipDialog
          rows={[{ id: o.id, code: o.code, customerName: o.customer?.fullName ?? o.shipAddress?.name ?? "" }]}
          onClose={() => {
            setSending(false);
          }}
          onDone={(r) => {
            setSending(false);
            setProblem(r.failed[0]?.reason ?? (r.pending.length > 0 ? TEXT_UNSURE : null));
            reloadOrder(qc, o.id);
          }}
        />
      )}
    </Section>
  );
}

function ShipmentView({ id, o, can }: { id: string; o: Order; can: (p: string) => boolean }) {
  const s = useCurrentShipment(id);
  return (
    <Section title="Vận chuyển">
      {s.isError ? (
        <p className="text-sm text-destructive">{errorMessage(s.error)}</p>
      ) : s.data === undefined ? (
        <LoadingLines />
      ) : (
        <ShipmentBody s={s.data} o={o} can={can} />
      )}
    </Section>
  );
}

function ShipmentBody({ s, o, can }: { s: Shipment; o: Order; can: (p: string) => boolean }) {
  const qc = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [synced, setSynced] = useState(false);
  const [now] = useState(() => Date.now());
  const sync = useWriteAction((key, b: { id: string }) =>
    unwrap(syncShipment({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const cancel = useWriteAction((key, b: { id: string; reason: string }) =>
    unwrap(cancelShipment({ path: { id: b.id }, body: { reason: b.reason }, headers: { "Idempotency-Key": key } })),
  );
  const manual = s.mode === "manual";
  const closed = isClosed(s.status);
  const service = s.service === undefined || s.service === "" ? "" : ` · ${s.service}`;
  const syncErr = s.lastSyncError === undefined || s.lastSyncError === "" ? null : syncErrorText(s.lastSyncError);
  const canCancel = s.status === "awaiting_pickup" && can("fulfillment.cancel");
  return (
    <div className="flex min-w-0 flex-col gap-3 text-sm">
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <OneLine text={`${s.accountName ?? s.carrierKey}${service}`} className="text-muted-foreground" />
          <Code cut className="text-base font-semibold">
            {s.trackingCode ?? s.code}
          </Code>
          <OneLine text={`Mã CRM ${s.code}`} className="text-xs text-muted-foreground" />
        </div>
        {/* Nhãn của hãng có thể dài: tối đa nửa dòng, cắt "…", để tên hãng, mã vận đơn còn chỗ. */}
        <StatusBadge hue={HUE[s.status]} className="max-w-1/2 min-w-0 shrink">
          <OneLine text={statusText(s)} />
        </StatusBadge>
      </div>
      <p className="text-xs text-muted-foreground">
        {manual
          ? "Hãng không báo trạng thái cho CRM. Cập nhật tay khi biết."
          : s.lastCarrierEventAt === undefined
            ? "Hãng chưa gửi cập nhật nào"
            : `Cập nhật lần cuối lúc ${shortTime(s.lastCarrierEventAt)} (hãng)`}
        {!manual && s.lastSyncedAt !== undefined && ` · CRM hỏi lúc ${shortTime(s.lastSyncedAt)}`}
        {!manual && syncErr !== null && ` · lần hỏi gần nhất lỗi: ${syncErr}`}
      </p>
      {s.stuckSince !== undefined && !closed && (
        <p className="rounded-md bg-st-red-bg p-2 text-st-red-fg">
          Hãng chưa cập nhật {hoursSilent(s, now)} giờ. CRM vẫn hỏi hãng theo lịch.
        </p>
      )}
      {s.status === "cancel_requested" && (
        <p className="rounded-md bg-muted/60 p-2">
          Đang chờ hãng xác nhận hủy — hàng chưa được trả về kho.
          {o.status === "cancel_requested"
            ? ' Hãng xác nhận thì đơn hủy hẳn, hàng về "có thể bán".'
            : ' Hãng xác nhận thì đơn về "Đã xác nhận", gửi bằng hãng khác được.'}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {s.fee !== undefined && (
          <>
            <dt className="text-muted-foreground">Phí hãng báo</dt>
            <dd className="text-right">
              <Money value={s.fee} />
            </dd>
          </>
        )}
        {s.weightGrams !== undefined && (
          <>
            <dt className="text-muted-foreground">Cân nặng</dt>
            <dd className="text-right">{`${String(s.weightGrams)} g${s.options?.inspection === "none" ? " · không cho xem hàng" : ""}`}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Thu hộ</dt>
        <dd className="text-right">
          <Money value={s.codAmount} />
        </dd>
      </dl>
      {!closed && (
        <div className="flex flex-wrap gap-2">
          {!manual && (
            <Button
              size="sm"
              variant="outline"
              disabled={sync.pending}
              onClick={() => {
                setSynced(false);
                void sync.run({ id: s.id }).then((r) => {
                  if (!r.ok) return;
                  setSynced(true);
                  void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
                });
              }}
            >
              Đồng bộ lại
            </Button>
          )}
          {/* Nút dẫn tới trang Đóng gói: hiện theo quyền của trang đó (warehouse/route.tsx), không thì tới trang thiếu quyền. */}
          {!manual && can("fulfillment.print") && can("fulfillment.pack") && can("inventory.read") && (
            <Button size="sm" variant="outline" asChild>
              <Link to="/warehouse/pack">In nhãn</Link>
            </Button>
          )}
          {canCancel && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => {
                cancel.reset();
                setCancelling(true);
              }}
            >
              Hủy vận đơn
            </Button>
          )}
        </div>
      )}
      {synced && (
        <p className="text-xs text-muted-foreground">Đã nhờ CRM hỏi hãng ngay; kết quả hiện ở đây khi hãng trả lời.</p>
      )}
      {sync.message !== null && <p className="text-destructive">{sync.message}</p>}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Hủy vận đơn ${s.trackingCode ?? s.code}?`}
        text='CRM gửi yêu cầu hủy cho hãng. Hãng xác nhận thì đơn về "Đã xác nhận" (hàng vẫn giữ cho đơn), gửi lại được.'
        confirmLabel="Hủy vận đơn"
        cancelLabel="Không hủy"
        danger
        busy={cancel.pending}
        reason={{ label: "Lý do hủy", placeholder: "Đổi hãng, gửi nhầm…", required: true }}
        error={cancel.message ?? undefined}
        onConfirm={(reason) =>
          void cancel.run({ id: s.id, reason: reason.trim() }).then((r) => {
            if (!r.ok) return;
            afterShipmentWrite(qc, s.id, o.id, r.data);
            setCancelling(false);
          })
        }
      />
    </div>
  );
}
