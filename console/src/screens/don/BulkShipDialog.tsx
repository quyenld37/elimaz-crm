// Hộp hỏi lại "Gửi SPX nhiều đơn" (Task 684; mockup docs/mockups/ux-1212 b2-hoi-lai; yêu cầu 2026-12-12 ca 10, 11).
// Mở ra thì đọc phí của từng đơn: lần báo phí gần nhất còn hạn (rẻ nhất), không có thì hỏi phí một lần và chờ kết quả.
// "Thôi" không gửi gì; "Gửi k đơn" gửi lần lượt từng đơn bằng dòng báo phí đã hiện (máy chủ kiểm từng đơn: giá cũ →
// quote_stale, đã có vận đơn → shipment_exists). Kết quả không chắc (SPX chưa trả lời: createState unknown, hay mất
// kết nối) ghi "chưa rõ kết quả", không tự gửi lại.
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
import { Button, Dialog, formatMoney, type BulkProblem } from "../../ui";
import { buildRows, isExpired, isPriced } from "../shipping/QuoteTable";
import { initialForm, toParams } from "../shipping/SendForm";

/** Lần đọc kết quả báo phí tối đa (mỗi giây một lần) trước khi báo "chưa có phí". */
const POLL_MAX = 15;
const POLL_MS = 1_000;

export const TEXT_UNSURE = "SPX chưa trả lời. CRM đang tra lại, không tự gửi lần nữa để tránh trùng vận đơn.";
const TEXT_NETWORK = "Chưa rõ kết quả (mất kết nối). Mở đơn để xem, không tự gửi lần nữa để tránh trùng vận đơn.";
const TEXT_STALE = "Giá đã cũ hoặc đơn vừa đổi. Mở đơn để báo phí lại rồi gửi.";

type Priced = { kind: "ok"; fee: number; body: CreateShipmentRequest } | { kind: "err"; reason: string };

export interface BulkShipResult {
  sent: string[];
  problems: BulkProblem[];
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
  rows: readonly OrderListItem[];
  /** Câu "n đơn còn lại … nên bỏ qua." (rỗng khi không bỏ đơn nào). */
  skippedText: string;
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
    const out: BulkShipResult = { sent: [], problems: [] };
    for (const r of rows) {
      const p = prices.get(r.id);
      if (p === undefined) continue;
      if (p.kind === "err") {
        out.problems.push({ key: r.id, code: r.code, reason: p.reason });
        continue;
      }
      const res = await ship.run({ id: r.id, body: p.body });
      if (res.ok) {
        if (res.data.createState === "unknown")
          out.problems.push({ key: r.id, code: r.code, reason: TEXT_UNSURE, pending: true });
        else out.sent.push(r.id);
      } else if (res.error instanceof ApiError && res.error.status < 500) {
        out.problems.push({
          key: r.id,
          code: r.code,
          reason: res.error.code === "quote_stale" ? TEXT_STALE : errorMessage(res.error),
        });
      } else {
        out.problems.push({ key: r.id, code: r.code, reason: TEXT_NETWORK, pending: true });
      }
    }
    setSending(false);
    onDone(out);
  };

  const n = ready.length;
  return (
    <Dialog
      open
      title={`Gửi SPX ${String(rows.length)} đơn?`}
      busy={sending}
      onClose={onClose}
      footer={
        <>
          <Button disabled={sending} onClick={onClose}>
            Thôi
          </Button>
          <Button
            variant="primary"
            loading={sending}
            disabledReason={loading ? "Đang hỏi phí SPX" : n === 0 ? "Chưa đơn nào có phí" : undefined}
            onClick={() => void send()}
          >
            {`Gửi ${String(n)} đơn`}
          </Button>
        </>
      }
    >
      <ul className="o-bship">
        {rows.map((r) => {
          const p = prices.get(r.id);
          return (
            <li key={r.id}>
              <span className="o-bship-who">
                <b className="num">{r.code}</b>
                <span className="small muted">{` · ${r.customerName}`}</span>
              </span>
              <span className={p?.kind === "err" ? "small o-bship-err" : "num"}>
                {p === undefined ? "Đang hỏi phí…" : p.kind === "ok" ? formatMoney(p.fee) : p.reason}
              </span>
            </li>
          );
        })}
      </ul>
      <dl className="o-sum">
        <dt className="o-sum-total">Tổng phí ước</dt>
        <dd className="o-sum-total num">{formatMoney(total)}</dd>
      </dl>
      <p className="small muted">{`${skippedText} Gửi nhầm vẫn hủy được khi SPX chưa lấy hàng.`.trim()}</p>
    </Dialog>
  );
}
