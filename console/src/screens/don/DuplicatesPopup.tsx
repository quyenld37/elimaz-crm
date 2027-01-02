// Popup "Nghi trùng" (plan don-hang.md, việc 12b): đơn đang xem và các đơn nghi trùng với nó, hủy đơn thừa hoặc báo
// không trùng ngay tại chỗ.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CircleX, Copy, ExternalLink, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { listOrderDuplicates, resolveOrderDuplicate, type OrderListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  PERM,
  Popup,
  PopupBody,
  PopupFooter,
  StatusBadge,
  Thumb,
  displayPhone,
  formatCount,
  thumbSrc,
  usePerms,
} from "../../shared/khung";
import { shortTime } from "../../app/time";
import { CancelOrder } from "./CancelOrder";
import { likeText, sameGoods, sharedSkus } from "./duplicateRules";
import { paidOf } from "./listRules";
import { failToast } from "./orderActions";
import { OrderStatusBadge } from "./orderBits";
import { ORDER_TOPIC } from "./orderData";
import { menuOrder, orderMenu } from "./orderMenu";
import { LoadOrder } from "./useOrderJobs";

/** Nhãn bấm được: mở popup các đơn trùng. */
export function DuplicateBadge({ code, onOpen }: { code: string; onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      aria-label={`Xem các đơn nghi trùng với ${code}`}
      className="h-auto rounded-full p-0 hover:bg-transparent hover:brightness-95 max-md:py-1.5"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <StatusBadge hue="orange" end={<ChevronRight aria-hidden />}>
        Nghi trùng
      </StatusBadge>
    </Button>
  );
}

/** Vì sao không hủy được ở đây. */
const NO_CANCEL: Partial<Record<OrderListItem["label"], string>> = {
  delivered: "Đã giao, không hủy được",
  delivery_failed: "Hãng đang giữ hàng",
  returning: "Hàng đang hoàn về",
  returned: "Đã hoàn về",
  sending: "Đang chờ hãng trả lời",
  cancel_requested: "Đang chờ hãng trả lời",
};

export function DuplicatesPopup({
  id,
  readOnly = false,
  onClose,
}: {
  id: string;
  /** Đơn ngoài phần được xem, chỉ mở ra đọc: không hủy, không kết luận. */
  readOnly?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const list = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "twins", id),
    queryFn: () => unwrap(listOrderDuplicates({ query: { orderId: id, limit: 100 } })),
  });
  const clear = useWriteAction((key, b: { other: string }) =>
    unwrap(
      resolveOrderDuplicate({
        path: { orderId: id, otherOrderId: b.other },
        body: { action: "not_duplicate" },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const [running, setRunning] = useState(false);
  const me = list.data?.items[0]?.order;
  const twins = (list.data?.items ?? []).map((x) => x.otherOrder);
  const hidden = list.data?.hiddenCount ?? 0;

  const notDuplicate = async () => {
    if (me === undefined) return;
    setRunning(true);
    for (const t of twins) {
      const r = await clear.run({ other: t.id });
      if (!r.ok) {
        failToast(`Chưa bỏ được nghi trùng với đơn ${t.code}`, r.error);
        break;
      }
      if (t === twins.at(-1)) {
        toast.success(`Đơn ${me.code} không còn nghi trùng`);
        onClose();
      }
    }
    setRunning(false);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  };

  const clears = !readOnly && can(PERM.orderDuplicates) && twins.length > 0 && hidden === 0;
  return (
    <Popup
      icon={Copy}
      tone="warning"
      size="md"
      title={
        me === undefined ? "Đơn nghi trùng" : `${me.customerName} có ${formatCount(twins.length + 1)} đơn nghi trùng`
      }
      text={
        me === undefined
          ? "Các đơn cùng khách, có sản phẩm chung"
          : `${displayPhone(me.shipPhone ?? "")} · Hỏi khách trước khi hủy, có thể khách đặt nhiều đơn thật`
      }
      busy={running}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        {list.data === undefined ? (
          list.isError ? (
            <ErrorBlock error={list.error} what="các đơn nghi trùng" onRetry={() => void list.refetch()} />
          ) : (
            <LoadingLines n={5} />
          )
        ) : me === undefined ? (
          hidden === 0 && <EmptyBlock title="Không còn đơn nào nghi trùng" />
        ) : (
          <ul className="flex flex-col gap-3">
            {[me, ...twins].map((o) => (
              <Twin
                key={o.id}
                o={o}
                me={me}
                can={readOnly && o.id === me.id ? () => false : can}
                busy={running}
                onCancel={setCancelling}
              />
            ))}
          </ul>
        )}
        {hidden > 0 && (
          <p className="rounded-lg bg-muted px-3 py-2 text-small text-foreground-mid">
            Còn {formatCount(hidden)} đơn nghi trùng ngoài phần bạn được xem. Nhờ quản lý kiểm tra.
          </p>
        )}
      </PopupBody>
      <PopupFooter
        cancel="Đóng"
        {...(clears ? { confirm: "Không trùng", onConfirm: () => void notDuplicate() } : {})}
        busy={running}
        onCancel={onClose}
      />
      {cancelling !== null && (
        <LoadOrder
          key={cancelling}
          id={cancelling}
          onClose={() => {
            setCancelling(null);
          }}
        >
          {(o) => (
            <CancelOrder
              o={o}
              duplicate
              onClose={() => {
                setCancelling(null);
              }}
            />
          )}
        </LoadOrder>
      )}
    </Popup>
  );
}

function Twin({
  o,
  me,
  can,
  busy,
  onCancel,
}: {
  o: OrderListItem;
  me: OrderListItem;
  can: (perm: string) => boolean;
  busy: boolean;
  onCancel: (id: string) => void;
}) {
  const mine = o.id === me.id;
  const same = sameGoods(me, o);
  const shared = mine ? new Set<string>() : sharedSkus(me, o);
  const act = orderMenu(menuOrder(o), can).find((m) => m.act === "cancel" || m.act === "carrierCancel")?.act;
  const paid = paidOf(o);
  const lines = o.lines ?? [];
  const more = (o.lineCount ?? lines.length) - lines.length;
  return (
    <li className={cn("overflow-hidden rounded-xl border", mine && "border-primary/40")}>
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5",
          mine ? "bg-primary-soft" : "bg-muted",
        )}
      >
        {mine ? (
          <span className="font-semibold tabular-nums">{o.code}</span>
        ) : (
          <a
            href={`/don?don=${encodeURIComponent(o.id)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-primary-strong tabular-nums hover:underline max-md:min-h-9"
          >
            {o.code} <ExternalLink className="size-3.5" aria-label="mở tab mới" />
          </a>
        )}
        {mine ? (
          <span className="text-small text-foreground-mid">Đơn đang xem</span>
        ) : (
          <StatusBadge hue={same ? "red" : "orange"}>{likeText(me, o)}</StatusBadge>
        )}
        <span className="ml-auto text-small text-foreground-mid tabular-nums">{shortTime(o.createdAt)}</span>
      </div>
      <ul className="flex flex-col px-3 py-2">
        {lines.map((l, i) => (
          <li key={`${l.sku} ${String(i)}`} className="flex items-center gap-2.5 py-1">
            <Thumb src={thumbSrc(l.thumbnail)} className="size-9" />
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2">{l.name}</div>
              <div className="text-xs text-foreground-mid">
                {l.sku}
                {!same && shared.has(l.sku) && <span className="font-semibold text-st-orange-fg"> · trùng</span>}
              </div>
            </div>
            <span className="shrink-0 tabular-nums">× {formatCount(l.qty)}</span>
          </li>
        ))}
        {more > 0 && <li className="text-xs text-foreground-mid">và {formatCount(more)} sản phẩm nữa</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-3 py-2">
        <OrderStatusBadge o={{ ...o, backAtShop: o.shipment?.status === "returned" }} />
        <Money value={o.grandTotal} className="font-semibold" />
        {paid > 0 && (
          <span className="text-small text-st-green-fg">
            đã trả <Money value={paid} className="[&>span]:text-st-green-fg" />
          </span>
        )}
        <div className="ml-auto">
          {act !== undefined ? (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive max-md:h-11"
              disabled={busy}
              aria-label={`${act === "cancel" ? "Hủy đơn" : "Báo hãng hủy"} ${o.code}`}
              onClick={() => {
                onCancel(o.id);
              }}
            >
              {act === "cancel" ? <CircleX /> : <Undo2 />} {act === "cancel" ? "Hủy đơn" : "Báo hãng hủy"}
            </Button>
          ) : (
            <span className="text-small text-foreground-mid">
              {NO_CANCEL[o.label] ??
                (can(PERM.orderCancel) ? "Bạn chưa có quyền báo hãng hủy" : "Bạn chưa có quyền hủy đơn")}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}
