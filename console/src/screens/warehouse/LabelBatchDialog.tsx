// Hộp kết quả "In nhãn" (HV23; chuyển sang khung mới ở Task 719): mỗi lô một tài khoản hãng, một tệp PDF của hãng; đọc
// trạng thái lô tới khi ready/failed (báo hiệu label_batch.ready, thêm đọc lại mỗi 3 giây phòng mất báo hiệu); lô lỗi có
// "Thử lại lô …" (in lại đúng các vận đơn của tài khoản đó); vận đơn bị bỏ qua (tự giao, nhập tay) có câu riêng.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  createLabelBatch,
  getLabelBatch,
  listCarrierAccounts,
  type LabelBatchCreated,
  type LabelBatchSummary,
  type OrderListItem,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { carrierName, safeFileUrl, skippedMessages } from "./warehouseRules";

/** Chủ đề báo hiệu lô nhãn xong (máy chủ: fulfillment signalLabelBatch). */
export const LABEL_BATCH_TOPIC = "label_batch.ready";
const POLL_MS = 3_000;
/** Liên kết ký sẵn sống 5 phút: đọc lại lô ready trước khi hết hạn để nút luôn mở được. */
const READY_REFRESH_MS = 240_000;

function sendRetry(key: string, shipmentIds: string[]): Promise<LabelBatchCreated> {
  return unwrap(createLabelBatch({ body: { shipmentIds }, headers: { "Idempotency-Key": key } }));
}

function BatchRow({
  batch,
  name,
  retrying,
  onRetry,
}: {
  batch: LabelBatchSummary;
  name: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  const q = useQuery({
    queryKey: queryKey(LABEL_BATCH_TOPIC, batch.id),
    queryFn: () => unwrap(getLabelBatch({ path: { id: batch.id } })),
    meta: { realtimeEntity: batch.id },
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st === undefined || st === "pending" ? POLL_MS : st === "ready" ? READY_REFRESH_MS : false;
    },
  });
  const count = `${String(batch.count)} vận đơn`;
  if (q.data?.status === "failed") {
    return (
      <Alert variant="destructive">
        <AlertTitle>{name}: hãng không trả nhãn.</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          Thử lại sau ít phút; các lô khác không ảnh hưởng.
          <Button size="sm" variant="outline" disabled={retrying} onClick={onRetry}>
            Thử lại lô {name}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  const url = q.data?.status === "ready" ? safeFileUrl(q.data.url) : null;
  return (
    <Item variant="outline" size="sm">
      <ItemContent>
        <ItemTitle>{name}</ItemTitle>
        <ItemDescription className={q.isError ? "text-destructive" : undefined}>
          {url !== null
            ? `${count} · sẵn sàng`
            : q.isError
              ? errorMessage(q.error)
              : `${count} · đang lấy nhãn từ hãng…`}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {url !== null ? (
          <Button size="sm" asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">
              Mở nhãn để in
            </a>
          </Button>
        ) : (
          <Button size="sm" disabled>
            Mở tệp nhãn
          </Button>
        )}
      </ItemActions>
    </Item>
  );
}

export interface LabelBatchDialogProps {
  created: LabelBatchCreated;
  /** Các đơn đã chọn khi bấm In nhãn (để biết mã đơn, hãng, tài khoản của từng vận đơn). */
  rows: readonly OrderListItem[];
  canReadAccounts: boolean;
  onClose: () => void;
}

export function LabelBatchDialog({ created, rows, canReadAccounts, onClose }: LabelBatchDialogProps) {
  const [batches, setBatches] = useState<readonly LabelBatchSummary[]>(created.batches);
  const retry = useWriteAction(sendRetry);
  const accounts = useQuery({
    queryKey: queryKey("fulfillment.carrier_accounts", "list"),
    queryFn: () => unwrap(listCarrierAccounts({ query: { limit: 100 } })),
    enabled: canReadAccounts,
  });
  const byShipment = new Map(rows.flatMap((r) => (r.shipment?.id === undefined ? [] : [[r.shipment.id, r] as const])));
  const skippedIds = new Set(created.skipped.map((s) => s.shipmentId));
  const nameOf = (accountId: string) => {
    const acc = accounts.data?.items.find((a) => a.id === accountId);
    if (acc !== undefined) return acc.name;
    const row = rows.find((r) => r.shipment?.carrierAccountId === accountId);
    return carrierName(row?.shipment?.carrierKey ?? "");
  };
  const skipped = skippedMessages(
    created.skipped,
    (id) => byShipment.get(id)?.shipment?.carrierKey ?? "",
    (id) => byShipment.get(id)?.code ?? id,
  );

  const runRetry = async (b: LabelBatchSummary) => {
    const ids = rows.flatMap((r) =>
      r.shipment?.id !== undefined &&
      r.shipment.carrierAccountId === b.carrierAccountId &&
      !skippedIds.has(r.shipment.id)
        ? [r.shipment.id]
        : [],
    );
    if (ids.length === 0) return;
    const res = await retry.run(ids);
    if (!res.ok) return;
    setBatches((cur) => [...cur.filter((x) => x.carrierAccountId !== b.carrierAccountId), ...res.data.batches]);
  };

  const total = batches.reduce((n, b) => n + b.count, 0) + created.skipped.length;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>In nhãn · {total} vận đơn</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {batches.map((b) => (
            <BatchRow
              key={b.id}
              batch={b}
              name={nameOf(b.carrierAccountId)}
              retrying={retry.pending}
              onRetry={() => void runRetry(b)}
            />
          ))}
          {skipped.length > 0 && (
            <Alert>
              <AlertDescription className="flex flex-col gap-1">
                {skipped.map((t) => (
                  <span key={t} className="font-medium">
                    {t}
                  </span>
                ))}
                In phiếu nhặt để dán mã đơn lên gói.
              </AlertDescription>
            </Alert>
          )}
          {batches.length === 0 && skipped.length === 0 && (
            <p className="text-sm text-muted-foreground">Không có vận đơn nào để in.</p>
          )}
          {retry.message !== null && (
            <Alert variant="destructive">
              <AlertDescription>{retry.message}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
