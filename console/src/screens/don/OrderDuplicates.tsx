// Màn Đơn trùng /don/trung (Task 719 phần 2; logic chuyển từ DuplicatePairs cũ; HV25). Mẫu đã chốt không vẽ màn này:
// theo kiểu PageHeader + Section của mẫu. Cặp đơn nghi trùng chưa xử lý, mới nhất trước; hai đơn cạnh nhau, sản phẩm
// chung tô nền. "Hủy đơn này" cần xác nhận (máy chủ hủy với lý do duplicate, gửi version của đơn đã đọc); "Không trùng"
// không cần xác nhận. Hệ thống không tự hủy. Đơn đã gửi hãng: máy chủ chỉ chuyển "Đang yêu cầu hủy" (Task 432).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  listOrderDuplicates,
  resolveOrderDuplicate,
  type Order,
  type OrderDuplicate,
  type OrderListItem,
  type ResolveOrderDuplicateRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import {
  Code,
  ConfirmDialog,
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingLines,
  Money,
  ORDER_HUE,
  PageHeader,
  Phone,
  Section,
  StatusBadge,
} from "../../shared/khung";
import { rowChip } from "./labels";
import { ORDER_TOPIC, reloadOrder, useOrder, useOrderSettings, usePerms, useSources } from "./orderData";

const percent = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** "Cách nhau 5 giờ 19 phút" từ hai mốc giờ. */
export function gapText(a: string, b: string): string {
  const min = Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / 60_000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `Cách nhau ${String(m)} phút`;
  return m === 0 ? `Cách nhau ${String(h)} giờ` : `Cách nhau ${String(h)} giờ ${String(m)} phút`;
}

/** Khoảng nghi trùng bằng chữ: dưới một giờ ghi phút ("6 phút"), không ghi "0,1 giờ". */
export function windowText(minutes: number): string {
  if (minutes < 60) return `${String(Math.round(minutes))} phút`;
  return `${percent.format(minutes / 60)} giờ`;
}

// Trạng thái hủy được (cancel.go): đơn đã gửi hãng thì máy chủ chuyển "Đang yêu cầu hủy".
const CANCELLABLE: ReadonlySet<OrderListItem["status"]> = new Set(["draft", "new", "confirmed"]);
const lineTotal = (it: Order["items"][number]) => it.netAmount + (it.allocatedOrderDiscount ?? 0);

function Side({
  row,
  detail,
  common,
  canResolve,
  onCancel,
}: {
  row: OrderListItem;
  detail: Order | undefined;
  common: ReadonlySet<string>;
  canResolve: boolean;
  onCancel: () => void;
}) {
  const sources = useSources();
  const a = detail?.shipAddress;
  const where = a === undefined ? "" : [a.line, a.wardName, a.provinceName].filter(Boolean).join(", ");
  const chip = rowChip(row);
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          data-cat-chu=""
          title={row.code}
          className="block min-w-0 truncate font-mono font-semibold text-primary underline"
          to={`/don?mo=${row.id}&nhom=all`}
        >
          {row.code}
        </Link>
        <span className="ml-auto shrink-0">
          <StatusBadge hue={ORDER_HUE[row.label]}>{chip.text}</StatusBadge>
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Tạo lúc</dt>
        <dd>{[shortTime(row.createdAt), sources.nameOf(row.trafficSourceId)].filter(Boolean).join(" · ")}</dd>
        <dt className="text-muted-foreground">Khách</dt>
        <dd className="min-w-0 break-words">
          {[row.customerName, detail?.customer?.code].filter(Boolean).join(" · ")}
        </dd>
        {a !== undefined && (
          <>
            <dt className="text-muted-foreground">Người nhận</dt>
            <dd className="min-w-0 break-words">
              {a.name} · <Phone value={a.phone} />
            </dd>
            {where !== "" && (
              <>
                <dt className="text-muted-foreground">Giao tới</dt>
                <dd className="min-w-0 break-words">{where}</dd>
              </>
            )}
          </>
        )}
      </dl>
      {detail === undefined ? (
        <LoadingLines />
      ) : (
        <ul className="flex flex-col gap-1">
          {detail.items.map((it) => (
            <li
              key={it.id}
              data-same={common.has(it.variantId) || undefined}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded px-1",
                common.has(it.variantId) && "bg-st-amber-bg text-st-amber-fg",
              )}
            >
              <Code cut className="flex-1">{`${it.sku} × ${String(it.qty)}`}</Code>
              <Money value={lineTotal(it)} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between font-semibold">
        <span>Tổng</span>
        <Money value={row.grandTotal} />
      </div>
      {canResolve && CANCELLABLE.has(row.status) && (
        <Button size="sm" variant="outline" disabled={detail === undefined} onClick={onCancel}>
          Hủy đơn này
        </Button>
      )}
    </div>
  );
}

function Pair({
  p,
  canResolve,
  pending,
  onResolve,
}: {
  p: OrderDuplicate;
  canResolve: boolean;
  pending: boolean;
  onResolve: (req: ResolveOrderDuplicateRequest) => void;
}) {
  const left = useOrder(p.order.id).data;
  const right = useOrder(p.otherOrder.id).data;
  const [confirm, setConfirm] = useState<"cancel_this" | "cancel_other" | null>(null);
  const lv = new Set(left?.items.map((i) => i.variantId) ?? []);
  const common = new Set((right?.items ?? []).map((i) => i.variantId).filter((v) => lv.has(v)));
  const target = confirm === "cancel_this" ? p.order : p.otherOrder;
  const kept = confirm === "cancel_this" ? p.otherOrder : p.order;
  const targetDetail = confirm === "cancel_this" ? left : right;
  const shipped = targetDetail?.currentShipmentId !== undefined;
  return (
    <article aria-label={`${p.order.code} và ${p.otherOrder.code}`}>
      <Section
        title={p.matchedBy === "customer" ? "Cùng khách" : "Cùng SĐT người nhận"}
        aside={
          <span className="flex gap-2 text-xs text-muted-foreground">
            {left !== undefined && right !== undefined && <span>{`Chung ${String(common.size)} sản phẩm`}</span>}
            <span>{gapText(p.order.createdAt, p.otherOrder.createdAt)}</span>
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 @2xl:grid-cols-2">
            <Side
              row={p.order}
              detail={left}
              common={common}
              canResolve={canResolve}
              onCancel={() => {
                setConfirm("cancel_this");
              }}
            />
            <Side
              row={p.otherOrder}
              detail={right}
              common={common}
              canResolve={canResolve}
              onCancel={() => {
                setConfirm("cancel_other");
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {p.order.customerId !== p.otherOrder.customerId && p.matchedBy !== "customer" && (
              <span className="text-xs text-muted-foreground">
                Hai hồ sơ khách khác nhau dùng cùng một số: xem gợi ý gộp ở hồ sơ khách.
              </span>
            )}
            {canResolve && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                disabled={pending}
                onClick={() => {
                  onResolve({ action: "not_duplicate" });
                }}
              >
                Không trùng
              </Button>
            )}
          </div>
        </div>
        <ConfirmDialog
          open={confirm !== null}
          onOpenChange={(x) => {
            if (!x) setConfirm(null);
          }}
          title={`Hủy đơn ${target.code}?`}
          text={
            shipped
              ? `Đơn đã gửi hãng. Đơn sẽ thành "Đang yêu cầu hủy" với lý do "Đơn trùng"; hàng chưa trả về kho, mã giảm giá chưa được trả lượt cho tới khi hãng xác nhận. Đơn ${kept.code} giữ nguyên.`
              : `Đơn bị hủy với lý do "Đơn trùng". Hàng của đơn trả về có thể bán ngay; mã giảm giá (nếu có) được trả lượt. Đơn ${kept.code} giữ nguyên.`
          }
          confirmLabel={shipped ? `Gửi yêu cầu hủy ${target.code}` : `Hủy ${target.code}`}
          cancelLabel="Quay lại"
          danger
          busy={pending || targetDetail === undefined}
          onConfirm={() => {
            if (targetDetail === undefined || confirm === null) return;
            onResolve({ action: confirm, version: targetDetail.version ?? 0 });
            setConfirm(null);
          }}
        />
      </Section>
    </article>
  );
}

export function OrderDuplicates() {
  const qc = useQueryClient();
  const perms = usePerms();
  const settings = useOrderSettings();
  const [toast, setToast] = useState<string | null>(null);
  const list = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "duplicates", "list"),
    queryFn: () => unwrap(listOrderDuplicates({ query: { limit: 100 } })),
  });
  const write = useWriteAction((k, b: { orderId: string; otherOrderId: string; req: ResolveOrderDuplicateRequest }) =>
    unwrap(
      resolveOrderDuplicate({
        path: { orderId: b.orderId, otherOrderId: b.otherOrderId },
        body: b.req,
        headers: { "Idempotency-Key": k },
      }),
    ),
  );
  const canResolve = perms.can("order.duplicates.resolve");
  const resolve = async (p: OrderDuplicate, req: ResolveOrderDuplicateRequest) => {
    setToast(null);
    const r = await write.run({ orderId: p.order.id, otherOrderId: p.otherOrder.id, req });
    // Thành công hay bị từ chối (409 người khác vừa sửa đơn): đọc lại hai đơn và danh sách để thấy bản mới.
    reloadOrder(qc, p.order.id);
    reloadOrder(qc, p.otherOrder.id);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "duplicates") });
    if (!r.ok) return;
    const after = req.action === "cancel_this" ? r.data.order : r.data.otherOrder;
    setToast(
      req.action === "not_duplicate"
        ? `Đã ghi ${p.order.code} và ${p.otherOrder.code} là không trùng.`
        : after.status === "cancel_requested"
          ? `Đã gửi yêu cầu hủy ${after.code}. Hàng chưa về kho cho tới khi hãng xác nhận; cặp còn ở danh sách tới lúc đó.`
          : `Đã hủy ${after.code}.`,
    );
  };
  const win = settings.data === undefined ? null : windowText(settings.data.duplicateWindowMinutes);
  const err = list.error;
  return (
    <div className="@container flex min-w-0 flex-col gap-4 p-3 md:p-5">
      <PageHeader
        title="Đơn trùng"
        aside={`Cặp đơn cùng khách hoặc cùng SĐT, chung ít nhất một sản phẩm (tô nền)${
          win === null ? "" : `, tạo cách nhau dưới ${win}`
        }. Hệ thống không tự hủy.`}
      />
      {toast !== null && (
        <p role="status" className="rounded-md bg-st-green-bg p-2 text-sm text-st-green-fg">
          {toast}
        </p>
      )}
      {write.message !== null && <p className="text-sm text-destructive">{write.message}</p>}
      {list.isPending ? (
        <LoadingLines />
      ) : list.isError ? (
        err instanceof ApiError && err.status === 403 ? (
          <ForbiddenBlock what="đơn trùng" />
        ) : (
          <ErrorBlock
            what="đơn trùng"
            {...(err instanceof ApiError && err.requestId !== undefined ? { requestId: err.requestId } : {})}
            onRetry={() => void list.refetch()}
          />
        )
      ) : list.data.items.length === 0 ? (
        <EmptyBlock
          title="Không có đơn trùng cần xem"
          text="Cặp đã xử lý không hiện lại. Đổi khoảng thời gian ở Cài đặt đơn."
        />
      ) : (
        <>
          {list.data.items.map((p) => (
            <Pair
              key={`${p.order.id}-${p.otherOrder.id}`}
              p={p}
              canResolve={canResolve}
              pending={write.pending}
              onResolve={(req) => void resolve(p, req)}
            />
          ))}
          {list.data.nextCursor !== undefined && (
            <p className="text-xs text-muted-foreground">
              Đang hiện 100 cặp mới nhất; xử lý bớt rồi tải lại trang để xem cặp cũ hơn.
            </p>
          )}
        </>
      )}
    </div>
  );
}
