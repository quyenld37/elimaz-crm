// Gửi hãng (SPX) một hay nhiều đơn: hỏi phí từng đơn theo khối lượng, tùy chọn đã nhập, sau đó
// gửi lần lượt bằng đúng dòng báo phí đã hiện. Kết quả không chắc → "chưa rõ", không tự gửi lại (tránh trùng vận đơn).
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import {
  createShipment,
  getOrder,
  listShippingQuotes,
  requestShippingQuotes,
  type CreateShipmentRequest,
  type Shipment,
  type ShippingQuote,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction, type WriteResult } from "../../app/idempotency";
import { settingsQuery } from "../../shared/refuseFee";
import { toParams, type Params } from "../shipping/parcelRules";
import { buildRows, isExpired, isPriced, quoteErrorText } from "../shipping/quoteRules";
import { bulkReason } from "./listRules";
import { sendAct } from "./orderActions";
import { parcelForm, parcelOf, serviceProblem, sizeOf, withRefuseFee, type ParcelSize } from "./parcelDraft";

const POLL_MAX = 15;
const POLL_MS = 1_000;
const TEXT_UNSURE = "Chưa rõ hãng đã nhận. CRM đang tra lại, không tự gửi lần nữa để tránh trùng vận đơn.";
const TEXT_NETWORK = "Chưa rõ kết quả (mất kết nối). Mở đơn để xem, đừng gửi lại ngay.";
export const TEXT_STALE = "Giá đã cũ hoặc đơn vừa đổi. Mở lại hộp này để báo phí mới.";

/** `confirm`: version của đơn chưa xác nhận, xác nhận trước khi gửi. */
export type Price =
  { ok: true; fee: number; body: CreateShipmentRequest; confirm?: number } | { ok: false; reason: string };
export type SendResult = { state: "sent" } | { state: "failed" | "unsure"; reason: string };

/** Kết quả một lần gửi hãng: xong, hãng không nhận, hay chưa rõ (không được tự gửi lại). */
export function sendOutcome(r: WriteResult<Shipment>): SendResult {
  if (r.ok) return r.data.createState === "unknown" ? { state: "unsure", reason: TEXT_UNSURE } : { state: "sent" };
  if (r.error instanceof ApiError && r.error.status < 500) {
    return { state: "failed", reason: r.error.code === "quote_stale" ? TEXT_STALE : errorMessage(r.error) };
  }
  return { state: "unsure", reason: TEXT_NETWORK };
}

/** Dòng báo phí còn hạn: đúng dịch vụ đã chọn ở đơn, không thì rẻ nhất (máy chủ đã xếp phí tăng dần). */
function quoteFor(items: readonly ShippingQuote[], pick: string): ShippingQuote | null {
  const now = Date.now();
  const rows = buildRows(items, [])
    .filter(isPriced)
    .filter((r) => !isExpired(r, now));
  return (rows.find((r) => r.key === pick) ?? rows[0])?.q ?? null;
}

const sleep = (ms: number) =>
  new Promise<void>((r) => {
    setTimeout(r, ms);
  });

/** `ids` không đổi trong lúc hộp mở. */
export function useShipSend(ids: readonly string[]) {
  const [prices, setPrices] = useState<ReadonlyMap<string, Price>>(new Map());
  const [results, setResults] = useState<ReadonlyMap<string, SendResult>>(new Map());
  const [sending, setSending] = useState(false);
  const qc = useQueryClient();
  const act = useWriteAction(sendAct);
  const quote = useWriteAction((key, b: { id: string; params: Params & ParcelSize }) =>
    unwrap(requestShippingQuotes({ path: { id: b.id }, body: b.params, headers: { "Idempotency-Key": key } })),
  );
  const ship = useWriteAction((key, b: { id: string; body: CreateShipmentRequest }) =>
    unwrap(createShipment({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const priceOne = useEffectEvent(async (id: string, live: () => boolean): Promise<Price> => {
    try {
      const order = await unwrap(getOrder({ path: { id } }));
      const raw = parcelOf(order);
      const parcel = withRefuseFee(raw, raw.feeOnRefuse === null ? (await qc.query(settingsQuery)).feeOnRefuse : 0);
      const params = toParams(parcelForm(order, parcel));
      const size = sizeOf(parcel);
      if (params === null || size === null)
        return { ok: false, reason: "Khối lượng, kích thước chưa đúng, mở đơn để sửa" };
      const asked = await quote.run({ id, params: { ...params, ...size } });
      if (!asked.ok) return { ok: false, reason: errorMessage(asked.error) };
      let q: ShippingQuote | null = null;
      let why: string | undefined;
      for (let i = 0; i < POLL_MAX && live(); i++) {
        const { items } = await unwrap(
          listShippingQuotes({ path: { id }, query: { requestId: asked.data.requestId } }),
        );
        q = quoteFor(items, parcel.pick);
        why = items.find((x) => x.errorCode !== undefined)?.errorCode;
        if ((q !== null && parcel.pick === "") || (items.length > 0 && !items.some((x) => x.status === "pending")))
          break;
        await sleep(POLL_MS);
      }
      if (q === null) return { ok: false, reason: quoteErrorText(why) };
      const problem = serviceProblem(q.service, order.codAmount, parcel);
      if (problem !== null) return { ok: false, reason: problem };
      return {
        ok: true,
        fee: q.feeTotal ?? 0,
        ...(order.status === "confirmed" ? {} : { confirm: order.version ?? 0 }),
        body: {
          carrierAccountId: q.carrierAccountId,
          ...(q.quoteId === undefined ? {} : { quoteId: q.quoteId }),
          ...(q.service === undefined ? {} : { service: q.service }),
          ...params,
          ...size,
        },
      };
    } catch (e) {
      return { ok: false, reason: errorMessage(e) };
    }
  });

  // Lần lượt từng đơn: useWriteAction chỉ chạy một lệnh ghi một lúc.
  const key = ids.join(",");
  useEffect(() => {
    let on = true;
    const live = () => on;
    void (async () => {
      for (const id of key.split(",")) {
        if (!live() || id === "") return;
        const p = await priceOne(id, live);
        if (live()) setPrices((m) => new Map(m).set(id, p));
      }
    })();
    return () => {
      on = false;
    };
  }, [key]);

  const sendOne = async (id: string, body: CreateShipmentRequest, version?: number): Promise<SendResult> => {
    if (version !== undefined) {
      const c = await act.run({ kind: "confirm", id, version });
      if (!c.ok) return { state: "failed", reason: `Chưa xác nhận được đơn: ${bulkReason(c.error)}` };
    }
    return sendOutcome(await ship.run({ id, body }));
  };

  /** Gửi các đơn đã có phí; trả số đơn gửi được và số đơn không thành. */
  const send = async () => {
    setSending(true);
    let sent = 0;
    let rest = 0;
    for (const id of ids) {
      const p = prices.get(id);
      if (p?.ok !== true) {
        rest += 1;
        continue;
      }
      const r = await sendOne(id, p.body, p.confirm);
      if (r.state === "sent") sent += 1;
      else rest += 1;
      setResults((m) => new Map(m).set(id, r));
    }
    setSending(false);
    return { sent, rest };
  };

  return {
    prices,
    results,
    send,
    sending,
    loading: ids.some((id) => !prices.has(id)),
    ready: ids.filter((id) => prices.get(id)?.ok === true).length,
  };
}
