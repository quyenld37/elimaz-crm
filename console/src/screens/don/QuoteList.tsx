// Bảng giá SPX của một đơn: tự hỏi khi mở, đổi khối lượng hay tùy chọn thì bấm Tính lại phí, hết hạn thì tự hỏi lại.
import { useEffect, useEffectEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { requestDraftShippingQuotes, requestShippingQuotes, type Order, type ShippingQuote } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { Money, formatCount, useDebounced } from "../../shared/khung";
import { toParams, type Params } from "../shipping/parcelRules";
import {
  buildRows,
  carrierName,
  isExpired,
  isPriced,
  quoteErrorText,
  resolvePick,
  type PickRow,
} from "../shipping/quoteRules";
import { queryKey } from "../../app/queryClient";
import { useNowUntil, useQuotes } from "../shipping/useShipment";
import { parcelForm, serviceProblem, sizeOf, type ParcelDraft, type ParcelSize } from "./parcelDraft";

export function useQuoteBoard(order: Order, parcel: ParcelDraft, onPick: (key: string) => void, enabled = true) {
  const [asked, setAsked] = useState<{ requestId: string; key: string } | null>(null);
  const ask = useWriteAction((key, b: { id: string; params: Params & ParcelSize }) =>
    unwrap(requestShippingQuotes({ path: { id: b.id }, body: b.params, headers: { "Idempotency-Key": key } })),
  );
  const params = toParams(parcelForm(order, parcel));
  const size = sizeOf(parcel);
  const key = JSON.stringify([params, size]);
  const recalc = async () => {
    if (!enabled || params === null || size === null) return;
    // Kích thước phải có ở báo giá: hãng tính cước theo nó, và máy chủ chặn gửi (quote_stale) khi hai bên khác nhau.
    const r = await ask.run({ id: order.id, params: { ...params, ...size } });
    if (r.ok) setAsked({ requestId: r.data.requestId, key });
  };
  const quotes = useQuotes(order.id, asked?.requestId ?? null, asked !== null);
  const items: readonly ShippingQuote[] = quotes.isPlaceholderData ? [] : (quotes.data?.items ?? []);
  const rows = buildRows(items, []);
  const until = items.flatMap((q) => (q.validUntil === undefined ? [] : [q.validUntil])).sort()[0];
  const now = useNowUntil(until);
  const expired = rows.some((r) => isExpired(r, now));

  // Mở ra, đơn vừa đổi hoặc phí hết hạn: hỏi phí mới.
  const auto = useEffectEvent(() => void recalc());
  useEffect(() => {
    const t = setTimeout(auto, 0);
    return () => {
      clearTimeout(t);
    };
  }, [order.id, order.version, enabled]);
  useEffect(() => {
    if (!expired) return undefined;
    const t = setTimeout(auto, 0);
    return () => {
      clearTimeout(t);
    };
  }, [expired]);

  const pick = resolvePick(rows, parcel.pick === "" ? null : parcel.pick);
  const loading =
    ask.pending ||
    (asked !== null && (quotes.isPending || quotes.isPlaceholderData)) ||
    items.some((q) => q.status === "pending");
  /** Ô nhập đã đổi so với lần hỏi phí. */
  const stale = asked !== null && asked.key !== key;
  const problem = pick?.kind === "quote" ? serviceProblem(pick.q.service, order.codAmount, parcel) : null;
  return {
    rows,
    pick,
    onPick,
    problem,
    loading,
    stale,
    expired,
    invalid: params === null || size === null,
    message: ask.message ?? (quotes.isError ? "Chưa đọc được bảng giá." : null),
    done: asked !== null && !loading,
    recalc,
    /** Đủ để gửi: giá đang hiện đúng với ô nhập và còn hạn. */
    ready:
      params !== null && size !== null && !stale && !loading && !expired && pick !== null && isPriced(pick)
        ? { quote: pick.q, params, size }
        : null,
  };
}
export type QuoteBoard = ReturnType<typeof useQuoteBoard>;

/** Đơn đang nhập, đủ để hỏi giá: nơi nhận, số món và tiền. */
export interface DraftOrder {
  provinceCode: string;
  wardCode: string;
  itemCount: number;
  subtotal: number;
  discountTotal: number;
  codAmount: number;
}

/** Bảng giá của đơn chưa lưu: tự hỏi lại khi nơi nhận, món hay gói hàng đổi và đã đứng yên. Giá này để xem và chọn dịch vụ;
 * gửi hãng thì so phí lại trên đơn đã lưu. */
function useDraftBoard(o: DraftOrder, parcel: ParcelDraft, onPick: (key: string) => void): QuoteBoard {
  const params = toParams(parcelForm(o, parcel));
  const size = sizeOf(parcel);
  const invalid = params === null || size === null;
  const body = {
    provinceCode: o.provinceCode,
    wardCode: o.wardCode,
    itemCount: o.itemCount,
    codAmount: o.codAmount,
    ...params,
    ...size,
  };
  const key = JSON.stringify(body);
  const settled = useDebounced(key, 600);
  const stale = key !== settled;
  const quotes = useQuery({
    queryKey: queryKey("shipping.draft-quotes", settled),
    enabled: !stale && !invalid,
    staleTime: Infinity,
    retry: false,
    // Hết hạn giá thì hỏi lại; hãng đang lỗi thì chờ nhân viên bấm Tính lại phí.
    refetchInterval: (q) => {
      const until = (q.state.data?.items ?? []).flatMap((x) => x.validUntil ?? []).sort()[0];
      return until === undefined ? false : Math.max(Date.parse(until) - Date.now(), 60_000);
    },
    // Chỉ chạy khi nội dung đã đứng yên, lúc đó `body` đúng là nội dung của khóa.
    queryFn: () => unwrap(requestDraftShippingQuotes({ body })),
  });
  const rows = buildRows(quotes.isError ? [] : (quotes.data?.items ?? []), []);
  const pick = resolvePick(rows, parcel.pick === "" ? null : parcel.pick);
  const loading = !invalid && (stale || quotes.isFetching);
  return {
    rows,
    pick,
    onPick,
    problem: pick?.kind === "quote" ? serviceProblem(pick.q.service, o.codAmount, parcel) : null,
    loading,
    stale: false,
    expired: false,
    invalid,
    message: quotes.isError && !loading ? errorMessage(quotes.error) : null,
    done: quotes.isSuccess && !loading,
    recalc: async () => {
      await quotes.refetch();
    },
    ready: !invalid && !loading && pick !== null && isPriced(pick) ? { quote: pick.q, params, size } : null,
  };
}
export interface ReadyQuote {
  quote: ShippingQuote & { feeTotal: number };
  params: Params;
  size: ParcelSize;
}

/** Câu lỗi kèm tên hãng: nhiều hãng cùng báo giá thì nhân viên phải biết hãng nào hỏng. */
const problemOf = (r: PickRow) =>
  r.kind === "quote" && r.q.status !== "ok" && r.q.status !== "pending"
    ? `${carrierName(r.q.carrierKey, r.q.accountName)}: ${quoteErrorText(r.q.errorCode)}`
    : null;

export function RecalcButton({ b, disabled = false }: { b: QuoteBoard; disabled?: boolean }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="max-md:h-9"
      disabled={b.loading || b.invalid || disabled}
      onClick={() => void b.recalc()}
    >
      {b.loading ? <Spinner /> : <RefreshCw />} Tính lại phí
    </Button>
  );
}

const COLS = "sm:grid-cols-[1.25rem_5rem_minmax(0,1fr)_7rem_7rem]";

/** Bảng chọn hãng và dịch vụ: mỗi dòng một dịch vụ, bấm cả dòng để chọn. */
export function QuoteTable({ b, disabled = false }: { b: QuoteBoard; disabled?: boolean }) {
  const priced = b.rows.filter(isPriced);
  const problems = [...new Set(b.rows.flatMap((r) => problemOf(r) ?? []))];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">Chọn hãng vận chuyển</span>
        <RecalcButton b={b} disabled={disabled} />
      </div>
      {b.stale && !b.loading && (
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Thông tin gói hàng vừa đổi. Bấm Tính lại phí để cập nhật.
        </p>
      )}
      {b.loading && priced.length === 0 ? (
        <Skeleton className="h-36 rounded-lg" />
      ) : (
        priced.length > 0 && (
          <div className={cn("overflow-hidden rounded-lg border", (b.stale || b.loading) && "opacity-50")}>
            <div
              className={cn(
                "hidden items-center gap-3 border-b bg-muted px-4 py-2 text-small font-semibold text-foreground-mid sm:grid",
                COLS,
              )}
              aria-hidden
            >
              <span className="col-start-2">Hãng</span>
              <span>Dịch vụ</span>
              <span>Dự kiến</span>
              <span className="text-right">Cước</span>
            </div>
            <RadioGroup
              aria-label="Hãng và dịch vụ vận chuyển"
              className="gap-0 divide-y"
              value={b.pick?.key ?? ""}
              onValueChange={b.onPick}
              disabled={disabled}
            >
              {priced.map((r) => {
                // 0: hãng không cho biết số ngày (SPX), không phải giao trong ngày.
                const days = r.q.expectedDays ? `${formatCount(r.q.expectedDays)} ngày` : "";
                return (
                  <Label
                    key={r.key}
                    className={cn(
                      "grid min-h-14 cursor-pointer grid-cols-[1.25rem_3rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 leading-snug font-normal hover:bg-muted",
                      COLS,
                      b.pick?.key === r.key && "bg-primary-soft hover:bg-primary-soft",
                    )}
                  >
                    <RadioGroupItem value={r.key} />
                    <span className="font-bold">{carrierName(r.q.carrierKey, r.q.accountName)}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{r.q.serviceName ?? r.q.service ?? "Tiêu chuẩn"}</span>
                      <span className="block truncate text-xs text-foreground-mid">Tài khoản {r.q.accountName}</span>
                      {days !== "" && <span className="block text-xs text-foreground-mid sm:hidden">{days}</span>}
                    </span>
                    <span className="text-foreground-mid max-sm:hidden">{days}</span>
                    <Money value={r.q.feeTotal} className="text-right text-base font-semibold" />
                  </Label>
                );
              })}
            </RadioGroup>
          </div>
        )
      )}
      {[...problems, ...(b.message === null ? [] : [b.message]), ...(b.problem === null ? [] : [b.problem])].map(
        (t) => (
          <p key={t} role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
            {t}
          </p>
        ),
      )}
      {b.done && b.rows.length === 0 && b.message === null && (
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Chưa cài tài khoản SPX nên chưa có phí.{" "}
          <Link to="/settings/carriers" className="font-semibold underline">
            Mở Cài đặt
          </Link>
        </p>
      )}
    </div>
  );
}

/** Bảng giá ở form sửa đơn: chọn xong thì tab Gửi vận chuyển và gửi nhiều đơn dùng đúng dịch vụ đó. `onFee` nhận phí của
 * dòng đang chọn (null: chưa có phí). */
export function QuoteList({
  order,
  parcel,
  onPick,
  onFee,
  enabled,
}: {
  order: Order;
  parcel: ParcelDraft;
  onPick: (key: string) => void;
  onFee: (fee: number | null) => void;
  /** Đã rõ mọi ô để hỏi phí. */
  enabled: boolean;
}) {
  return <FeeTable b={useQuoteBoard(order, parcel, onPick, enabled)} onFee={onFee} />;
}

/** Bảng giá ở form Thêm đơn, đơn chưa lưu. */
export function DraftQuoteList({
  order,
  parcel,
  onPick,
  onFee,
}: {
  order: DraftOrder;
  parcel: ParcelDraft;
  onPick: (key: string) => void;
  onFee: (fee: number | null) => void;
}) {
  return <FeeTable b={useDraftBoard(order, parcel, onPick)} onFee={onFee} />;
}

function FeeTable({ b, onFee }: { b: QuoteBoard; onFee: (fee: number | null) => void }) {
  const fee = b.ready?.quote.feeTotal ?? null;
  const tell = useEffectEvent(onFee);
  useEffect(() => {
    tell(fee);
    // Bảng giá đóng lại (đơn hết món, bỏ xã): phí cũ không còn dùng được.
    return () => {
      tell(null);
    };
  }, [fee]);
  return <QuoteTable b={b} />;
}
