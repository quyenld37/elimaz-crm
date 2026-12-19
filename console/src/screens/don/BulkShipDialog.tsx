// Hộp hỏi lại "Gửi SPX nhiều đơn" (Task 684; chuyển sang khung mới ở Task 719). Mở ra thì đọc phí của từng đơn: lần
// báo phí gần nhất còn hạn (rẻ nhất), không có thì hỏi phí một lần và chờ kết quả. "Thôi" không gửi gì; "Gửi k đơn" gửi
// lần lượt từng đơn bằng dòng báo phí đã hiện (máy chủ kiểm từng đơn: giá cũ → quote_stale, đã có vận đơn →
// shipment_exists). Kết quả không chắc (SPX chưa trả lời: createState unknown, hay mất kết nối) ghi "chưa rõ kết quả",
// không tự gửi lại.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  createShipment,
  getOrder,
  listShippingQuotes,
  requestShippingQuotes,
  type CreateShipmentRequest,
  type OrderListItem,
  type ShippingQuote,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Code, Money, OneLine, type BulkItem, type BulkSkip } from "../../shared/khung";
import { initialForm, toParams } from "../shipping/parcelRules";
import { buildRows, isExpired, isPriced } from "../shipping/quoteRules";

/** Lần đọc kết quả báo phí tối đa (mỗi giây một lần) trước khi báo "chưa có phí". */
const POLL_MAX = 15;
const POLL_MS = 1_000;

export const TEXT_UNSURE = "SPX chưa trả lời. CRM đang tra lại, không tự gửi lần nữa để tránh trùng vận đơn.";
const TEXT_NETWORK = "Chưa rõ kết quả (mất kết nối). Mở đơn để xem, không tự gửi lần nữa để tránh trùng vận đơn.";
const TEXT_STALE = "Giá đã cũ hoặc đơn vừa đổi. Mở đơn để báo phí lại rồi gửi.";

type Priced = { kind: "ok"; fee: number; body: CreateShipmentRequest } | { kind: "err"; reason: string };

export interface BulkShipResult {
  sent: string[];
  failed: BulkSkip[];
  pending: BulkItem[];
}

/** Dòng báo phí rẻ nhất còn hạn trong items (đã xếp theo phí tăng dần ở máy chủ). */
function cheapest(items: readonly ShippingQuote[]): ShippingQuote | null {
  const now = Date.now();
  for (const r of buildRows(items, [])) {
    if (r.kind === "quote" && isPriced(r) && !isExpired(r, now)) return r.q;
  }
  return null;
}

const sleep = (ms: number) =>
  new Promise<void>((r) => {
    setTimeout(r, ms);
  });

export function BulkShipDialog({
  rows,
  skippedText,
  onClose,
  onDone,
}: {
  /** Đơn gửi được (đã xác nhận, chưa có vận đơn), theo thứ tự trên danh sách. */
  rows: readonly Pick<OrderListItem, "id" | "code" | "customerName">[];
  /** Câu "n đơn còn lại … nên bỏ qua." (không có khi không bỏ đơn nào). */
  skippedText?: string;
  onClose: () => void;
  onDone: (r: BulkShipResult) => void;
}) {
  const [prices, setPrices] = useState<ReadonlyMap<string, Priced>>(new Map());
  const [sending, setSending] = useState(false);
  const quote = useWriteAction((key, b: { id: string; params: NonNullable<ReturnType<typeof toParams>> }) =>
    unwrap(requestShippingQuotes({ path: { id: b.id }, body: b.params, headers: { "Idempotency-Key": key } })),
  );
  const ship = useWriteAction((key, b: { id: string; body: CreateShipmentRequest }) =>
    unwrap(createShipment({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const alive = useRef(true);
  const live = () => alive.current;

  const priceOne = useEffectEvent(async (id: string): Promise<Priced> => {
    try {
      const o = await unwrap(getOrder({ path: { id } }));
      const params = toParams(initialForm(o));
      if (params === null) return { kind: "err", reason: "Khai giá chưa đúng dạng. Mở đơn để gửi." };
      let q = cheapest((await unwrap(listShippingQuotes({ path: { id } }))).items);
      if (q === null) {
        const r = await quote.run({ id, params });
        if (!r.ok) return { kind: "err", reason: errorMessage(r.error) };
        for (let i = 0; i < POLL_MAX && q === null && live(); i++) {
          await sleep(POLL_MS);
          const page = await unwrap(listShippingQuotes({ path: { id }, query: { requestId: r.data.requestId } }));
          q = cheapest(page.items);
          if (q === null && !page.items.some((x) => x.status === "pending")) break;
        }
      }
      if (q === null) return { kind: "err", reason: "Chưa có phí SPX. Mở đơn để báo phí." };
      return {
        kind: "ok",
        fee: q.feeTotal ?? 0,
        body: {
          carrierAccountId: q.carrierAccountId,
          ...(q.quoteId === undefined ? {} : { quoteId: q.quoteId }),
          ...(q.service === undefined ? {} : { service: q.service }),
          ...params,
        },
      };
    } catch (e) {
      return { kind: "err", reason: errorMessage(e) };
    }
  });

  // Hỏi phí lần lượt (một lệnh ghi một lúc: useWriteAction gộp lần bấm trùng).
  const ids = rows.map((r) => r.id).join(",");
  useEffect(() => {
    alive.current = true;
    void (async () => {
      for (const id of ids.split(",")) {
        if (!live() || id === "") return;
        const p = await priceOne(id);
        if (live()) setPrices((m) => new Map(m).set(id, p));
      }
    })();
    return () => {
      alive.current = false;
    };
  }, [ids]);

  const ready = rows.filter((r) => prices.get(r.id)?.kind === "ok");
  const loading = rows.some((r) => !prices.has(r.id));
  const total = ready.reduce((n, r) => {
    const p = prices.get(r.id);
    return n + (p?.kind === "ok" ? p.fee : 0);
  }, 0);

  const send = async () => {
    setSending(true);
    const out: BulkShipResult = { sent: [], failed: [], pending: [] };
    for (const r of rows) {
      const p = prices.get(r.id);
      if (p === undefined) continue;
      if (p.kind === "err") {
        out.failed.push({ id: r.id, code: r.code, reason: p.reason });
        continue;
      }
      const res = await ship.run({ id: r.id, body: p.body });
      if (res.ok) {
        if (res.data.createState === "unknown") out.pending.push({ id: r.id, code: r.code });
        else out.sent.push(r.id);
      } else if (res.error instanceof ApiError && res.error.status < 500) {
        out.failed.push({
          id: r.id,
          code: r.code,
          reason: res.error.code === "quote_stale" ? TEXT_STALE : errorMessage(res.error),
        });
      } else {
        out.failed.push({ id: r.id, code: r.code, reason: TEXT_NETWORK });
      }
    }
    setSending(false);
    onDone(out);
  };

  const n = ready.length;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !sending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gửi SPX {rows.length} đơn?</DialogTitle>
          <DialogDescription>
            {`${skippedText ?? ""} Gửi nhầm vẫn hủy được khi SPX chưa lấy hàng.`.trim()}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col divide-y overflow-y-auto text-sm">
          {rows.map((r) => {
            const p = prices.get(r.id);
            return (
              <li key={r.id} className="flex min-w-0 items-center gap-3 py-2">
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Code className="shrink-0 font-medium">{r.code}</Code>
                  <OneLine text={`· ${r.customerName}`} className="text-muted-foreground" />
                </span>
                {p === undefined ? (
                  <span className="text-muted-foreground">Đang hỏi phí…</span>
                ) : p.kind === "ok" ? (
                  <Money value={p.fee} />
                ) : (
                  <span className="max-w-60 text-right text-xs text-destructive">{p.reason}</span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between border-t pt-3 text-sm font-semibold">
          <span>Tổng phí ước</span>
          <Money value={total} />
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={sending} onClick={onClose}>
            Thôi
          </Button>
          <Button disabled={sending || loading || n === 0} onClick={() => void send()}>
            {sending && <Spinner />}
            {loading ? "Đang hỏi phí SPX…" : `Gửi ${String(n)} đơn`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
