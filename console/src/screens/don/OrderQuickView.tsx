// Khung làm việc bên phải của danh sách đơn (Task 564 HV15; làm lại ở Task 684 theo docs/mockups/ux-1212 a-xac-nhan,
// b-gui-hang, c-dong-goi, e-gui-lai): làm trọn một đơn mà không rời danh sách — xác nhận (sửa, hủy đơn), kiểm rồi gửi
// SPX, in nhãn, đã đóng gói, hủy vận đơn khi gửi nhầm (SPX xác nhận hủy thì về bước gửi). Một nút chính theo bước của
// đơn; nút chính khóa tới khi đơn mới mở đọc xong từ máy chủ (bấm đúp không chạy luôn đơn kế). Đơn ở bước khác (đang
// tạo vận đơn, đang giao…) hiện khối Vận chuyển như trang chi tiết; trang đầy đủ ở ⋯ của khung.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { getOrder, type Order, type OrderListItem } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Notice, PageState, StatusChip, Steps, WorkActions, WorkPanel, Button, type WorkQueue } from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { carrierName } from "../shipping/QuoteTable";
import { ShippingPanel } from "../shipping/ShippingPanel";
import { useCurrentShipment } from "../shipping/useShipment";
import { CancelDialog } from "./CancelDialog";
import { EditOrderDialog } from "./EditOrderDialog";
import { rowChip } from "./labels";
import { ORDER_TOPIC, entityMeta, orderKey, reloadOrder, usePerms } from "./orderData";
import { sendAct } from "./orderActions";
import { nextStep } from "./orderStep";
import { Items, PackStep, Payment, ShipTo } from "./OrderWorkSteps";

const STEPS = ["Xác nhận", "Gửi hãng", "Đóng gói", "Giao xong"];
const TEXT_MOVED = "Đơn vừa đổi ở chỗ khác; khung đã đọc lại bản mới, kiểm rồi bấm lại.";

/** Bước đang tới của đơn trên thanh bước (0 Xác nhận … 4 xong hết); null: đơn hủy, đang hủy, hoàn (không theo bốn bước). */
function stepOf(o: Order): number | null {
  if (o.status === "draft" || o.status === "new") return 0;
  if (o.status === "delivered") return 4;
  if (o.status !== "confirmed") return null;
  return o.currentShipmentId === undefined ? 1 : 2;
}

export function OrderQuickView({
  id,
  queue,
  where,
  row,
}: {
  id: string;
  queue: WorkQueue;
  /** Tên tab đang đi lần lượt. */
  where: string;
  row: OrderListItem | undefined;
}) {
  const navigate = useNavigate();
  // Luôn đọc lại khi mở (kể cả đơn có sẵn trong bộ nhớ): nút chính chỉ mở khóa khi bản mới nhất đã về (ca 8).
  const q = useQuery({
    queryKey: orderKey(id),
    meta: entityMeta(id),
    refetchOnMount: "always",
    queryFn: () => unwrap(getOrder({ path: { id } })),
  });
  const ready = q.isSuccess && q.isFetchedAfterMount && !q.isFetching;
  // Tải sẵn đơn kế tiếp: xong bước tự mở đơn kế thì hiện ngay, không chớp trắng "Đang tải đơn".
  const qc = useQueryClient();
  const nextId = queue.nextId;
  useEffect(() => {
    if (nextId === null) return;
    qc.query({
      queryKey: orderKey(nextId),
      meta: entityMeta(nextId),
      queryFn: () => unwrap(getOrder({ path: { id: nextId } })),
    }).catch(() => undefined);
  }, [qc, nextId]);
  const o = q.data;
  const name = o?.customer?.fullName ?? row?.customerName ?? "";
  const phone = o?.shipAddress?.phone ?? row?.shipPhone;
  const chip = o === undefined ? undefined : rowChip({ ...o, label: o.label ?? "new" });
  const shownPhone = phone === undefined || phone === "" ? "" : displayPhone(phone);
  const step = o === undefined ? null : stepOf(o);
  return (
    <WorkPanel
      title={row?.code ?? o?.code ?? "Đơn"}
      queue={queue}
      where={where}
      badge={chip !== undefined && <StatusChip tone={chip.tone}>{chip.text}</StatusChip>}
      subText={[name, shownPhone].filter((x) => x !== "").join(" · ")}
      sub={
        <>
          <b>{name}</b>
          {shownPhone !== "" && <span className="num">{name === "" ? shownPhone : `· ${shownPhone}`}</span>}
        </>
      }
      head={step !== null && <Steps label="Các bước của đơn" steps={STEPS} current={step} />}
      menu={[
        {
          label: "Mở trang đầy đủ",
          onSelect: () => {
            void navigate(`/don/${id}`);
          },
        },
      ]}
    >
      <PageState query={q} label="Đang tải đơn" what="tải đơn">
        {(d) => <WorkBody o={d} row={row} locked={!ready} onDone={queue.done} />}
      </PageState>
    </WorkPanel>
  );
}

const FORM_SCOPE = ["lines", "discounts", "coupon", "address", "shipping", "carrierNote"] as const;

function WorkBody({
  o,
  row,
  locked,
  onDone,
}: {
  o: Order;
  row: OrderListItem | undefined;
  locked: boolean;
  onDone: () => void;
}) {
  const { can } = usePerms();
  const [dialog, setDialog] = useState<"edit" | "cancel" | null>(null);
  const closeDialog = () => {
    setDialog(null);
  };
  const scope = o.editScope;
  const canEdit = can("order.update") && scope !== undefined && FORM_SCOPE.some((k) => scope[k]);
  const edit = canEdit
    ? () => {
        setDialog("edit");
      }
    : undefined;
  const open = o.status === "draft" || o.status === "new";
  return (
    <>
      {open ? (
        <ConfirmStep
          o={o}
          locked={locked}
          onDone={onDone}
          onEdit={edit}
          scope={scope}
          onCancel={
            can("order.cancel")
              ? () => {
                  setDialog("cancel");
                }
              : undefined
          }
        />
      ) : o.status === "confirmed" && o.currentShipmentId === undefined ? (
        <>
          <ShippingPanel
            order={o}
            compact={{ locked, onSent: onDone }}
            {...(edit === undefined ? {} : { onEdit: edit })}
          />
          <Items items={o.items} title="Sản phẩm" />
        </>
      ) : o.currentShipmentId !== undefined ? (
        <ShipmentStep o={o} row={row} locked={locked} onDone={onDone} />
      ) : (
        <>
          <ShipTo o={o} />
          <Items items={o.items} title="Sản phẩm" />
          <Payment o={o} />
        </>
      )}
      {dialog === "edit" && <EditOrderDialog order={o} onClose={closeDialog} />}
      {dialog === "cancel" && <CancelDialog order={o} onClose={closeDialog} />}
    </>
  );
}

function ConfirmStep({
  o,
  locked,
  onDone,
  onEdit,
  onCancel,
  scope,
}: {
  o: Order;
  locked: boolean;
  onDone: () => void;
  onEdit: (() => void) | undefined;
  onCancel: (() => void) | undefined;
  scope: Order["editScope"];
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const act = useWriteAction(sendAct);
  const step = nextStep(o, can);
  const moved = act.error instanceof ApiError && act.error.code === "version_conflict";
  const run = async () => {
    if (step === null || step.kind === "blocked") return;
    const r = await act.run({ kind: step.kind, id: o.id, version: o.version ?? 0 });
    reloadOrder(qc, o.id);
    if (!r.ok) return;
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    onDone();
  };
  const notes =
    step === null
      ? can("order.confirm")
        ? []
        : ["Cần quyền xác nhận đơn"]
      : step.kind === "blocked"
        ? [step.why]
        : [];
  return (
    <>
      {o.pendingReason === "discount_approval" && (
        <Notice tone="warn">Giảm tay vượt mức của shop, cần Chủ hoặc Quản lý duyệt.</Notice>
      )}
      <ShipTo o={o} onEdit={scope?.address === true ? onEdit : undefined} />
      <Items items={o.items} title="Sản phẩm" onEdit={scope?.lines === true ? onEdit : undefined} />
      <Payment o={o} />
      {moved ? (
        <Notice tone="warn">{TEXT_MOVED}</Notice>
      ) : (
        act.message !== null && <Notice tone="err">{act.message}</Notice>
      )}
      <WorkActions locked={locked || act.pending} notes={notes}>
        {step !== null && step.kind !== "blocked" && (
          <Button variant="primary" loading={act.pending} onClick={() => void run()}>
            {step.kind === "confirm" ? "Xác nhận đơn" : step.text}
          </Button>
        )}
        {onCancel !== undefined && (
          <Button variant="danger-line" onClick={onCancel}>
            Hủy đơn
          </Button>
        )}
      </WorkActions>
    </>
  );
}

function ShipmentStep({
  o,
  row,
  locked,
  onDone,
}: {
  o: Order;
  row: OrderListItem | undefined;
  locked: boolean;
  onDone: () => void;
}) {
  const s = useCurrentShipment(o.currentShipmentId);
  if (s.isError) return <Notice tone="err">Chưa đọc được vận đơn của đơn này.</Notice>;
  if (s.data === undefined) return <p className="small muted">Đang tải vận đơn…</p>;
  if (s.data.status === "awaiting_pickup")
    return <PackStep o={o} s={s.data} row={row} locked={locked} onDone={onDone} />;
  if (s.data.status === "cancel_requested") {
    const tracking = s.data.trackingCode ?? s.data.code;
    const carrier = carrierName(s.data.carrierKey, s.data.accountName ?? s.data.carrierKey);
    return (
      <>
        <Notice tone="info">{`Đang chờ ${carrier} xác nhận hủy vận đơn ${tracking}. Xác nhận xong khung về bước gửi, thông tin đơn giữ nguyên.`}</Notice>
        <Items items={o.items} title="Sản phẩm" />
      </>
    );
  }
  return (
    <>
      <ShippingPanel order={o} />
      <Items items={o.items} title="Sản phẩm" />
    </>
  );
}
