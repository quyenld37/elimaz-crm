// Khối tiền của khung chi tiết đơn (Task 719 phần 2; logic chuyển từ PaymentsBox, RecordPaymentDialog, OrderRefundsCard,
// RefundDialogs cũ, M3 Task 138, 524; HV33, HV34). Mẫu đã chốt không vẽ hai khối này: theo kiểu Section của mẫu.
// - "Tiền đã thu": phiếu thu, cọc, cấn trừ, hoàn của đơn (mới nhất trước, theo trang), nút "Ghi phiếu thu" (mờ kèm lý
//   do khi đơn đã gửi hãng hay không còn nhận tiền). Chỉ người có cash.payments.record thấy khối. Số tổng đã ở khối
//   Thanh toán nên không vẽ lại. Đơn đổi mà kho nhận thiếu: cảnh báo chênh lệch, CRM không tự sửa phiếu cấn trừ.
// - "Nghĩa vụ hoàn" (cash.cod.read): mỗi nghĩa vụ của đơn, "Ghi phiếu chi" (cash.refunds.record), "Miễn hoàn"
//   (cash.refunds.waive). Không có nghĩa vụ → không vẽ; đang tải → không vẽ (không giả là rỗng).
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listOrderPayments,
  listRefundObligations,
  payRefundObligation,
  recordPayment,
  waiveRefundObligation,
  type Order,
  type Payment,
  type PaymentPage,
  type RecordPaymentRequest,
  type RefundObligation,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FormDialog, LoadingLines, Money, Section, StatusBadge, formatMoney, type Hue } from "../../shared/khung";
import { useReplacedReturn } from "../payments/exchangeData";
import {
  METHOD_TEXT,
  RECORD_METHODS,
  SOURCE_TEXT,
  TEXT_NOT_COUNTED,
  codAfter,
  obligationState,
  paymentBlock,
  shortCredit,
} from "../payments/paymentRules";
import { parseMoney } from "../products/editRules";
import { ORDER_TOPIC, entityMeta, reloadOrder } from "./orderData";

const PAGE = 50;
const MAX_REF = 128;
/** Chủ đề của trang Nghĩa vụ hoàn (Task 728): ghi ở đây thì trang đó cũng đọc lại. */
const OBLIGATION_TOPIC = "cash.refund_obligations";
export const paymentsKey = (orderId: string) => queryKey(ORDER_TOPIC, "payments", orderId);
const obligationsKey = (orderId: string) => queryKey(OBLIGATION_TOPIC, "order", orderId);

/** Tiền có dấu: âm ghi "−" (hoàn tiền cho khách). */
const signed = (v: number) => (v < 0 ? `−${formatMoney(-v)}` : formatMoney(v));

/** Cảnh báo kho nhận thiếu của đơn đổi o (Task 116); không có gì để báo → null. */
function ShortCreditNote({ o, payments, complete }: { o: Order; payments: readonly Payment[]; complete: boolean }) {
  const { rid, ret } = useReplacedReturn(o);
  const r = ret.data;
  if (rid === undefined || !complete || r === undefined) return null;
  if (r.status !== "restocked" && r.status !== "closed") return null;
  const credited = payments
    .filter((p) => p.method === "exchange_credit" && p.reference === `exchange:${rid}`)
    .reduce((s, p) => s + p.amount, 0);
  const short = shortCredit(credited, r.refundAmount);
  if (short === 0) return null;
  const how =
    paymentBlock(o) === null
      ? `thu thêm ${formatMoney(short)} của khách bằng "Ghi phiếu thu" trước khi gửi hãng`
      : `đơn đã gửi hãng nên COD không đổi được; kế toán thu riêng ${formatMoney(short)} của khách, hoặc ghi chú vào đơn nếu shop bỏ qua phần này`;
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {`Kho nhận thiếu hàng của phiếu đổi ${r.code}: đã cấn trừ ${formatMoney(credited)} nhưng tiền hoàn cuối chỉ ${formatMoney(r.refundAmount)}, khách được cấn nhiều hơn ${formatMoney(short)}. CRM không tự sửa phiếu cấn trừ (sổ phiếu chỉ ghi thêm). Cách xử lý: ${how}.`}
      </AlertDescription>
    </Alert>
  );
}

export function PaymentsBlock({ o }: { o: Order }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const list = useInfiniteQuery({
    queryKey: paymentsKey(o.id),
    meta: entityMeta(o.id),
    initialPageParam: "",
    getNextPageParam: (last: PaymentPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        listOrderPayments({
          path: { id: o.id },
          query: pageParam === "" ? { limit: PAGE } : { limit: PAGE, cursor: pageParam },
        }),
      ),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const why = paymentBlock(o);
  return (
    <Section
      title="Tiền đã thu"
      aside={
        <Button
          size="sm"
          variant="outline"
          disabled={why !== null}
          title={why ?? undefined}
          onClick={() => {
            setOpen(true);
          }}
        >
          Ghi phiếu thu
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        {why !== null && <p className="text-xs text-muted-foreground">{why}</p>}
        {list.isPending ? (
          <LoadingLines />
        ) : list.isError && list.data === undefined ? (
          <p className="text-destructive">{errorMessage(list.error)}</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground">Chưa có phiếu thu, cọc nào.</p>
        ) : (
          <ul aria-label="Phiếu thu của đơn" className="flex flex-col divide-y">
            {rows.map((p) => {
              const sub = [p.reference ?? "", p.actor?.name ?? ""].filter((x) => x !== "").join(" · ");
              return (
                <li key={p.id} className="flex min-w-0 items-start gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{METHOD_TEXT[p.method]}</span>
                    <span className="text-xs break-words text-muted-foreground">
                      {shortTime(p.receivedAt)}
                      {sub === "" ? "" : ` · ${sub}`}
                    </span>
                  </div>
                  <span className="shrink-0 tabular-nums">{signed(p.amount)}</span>
                </li>
              );
            })}
          </ul>
        )}
        {list.hasNextPage && (
          <Button
            variant="link"
            size="sm"
            className="self-start px-0"
            disabled={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            {list.isFetchingNextPage && <Spinner />}
            Xem thêm phiếu
          </Button>
        )}
        <ShortCreditNote o={o} payments={rows} complete={list.isSuccess && !list.hasNextPage} />
      </div>
      {open && (
        <RecordPaymentDialog
          o={o}
          onClose={() => {
            setOpen(false);
          }}
          onDone={() => {
            setOpen(false);
            reloadOrder(qc, o.id);
            void qc.invalidateQueries({ queryKey: paymentsKey(o.id) });
          }}
        />
      )}
    </Section>
  );
}

function RecordPaymentDialog({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<RecordPaymentRequest["method"]>("bank_transfer");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [at, setAt] = useState("");
  const [tried, setTried] = useState(false);
  const write = useWriteAction((key, b: { id: string; req: RecordPaymentRequest }) =>
    unwrap(recordPayment({ path: { id: b.id }, body: b.req, headers: { "Idempotency-Key": key } })),
  );
  const prepaid = o.prepaidTotal ?? 0;
  const left = Math.max(o.grandTotal - prepaid, 0);
  const n = parseMoney(amount);
  const atDate = at === "" ? null : new Date(at);
  const why =
    n === null || n <= 0
      ? "Nhập số tiền (đồng)"
      : n > left
        ? `Vượt số còn phải thu ${formatMoney(left)}`
        : atDate !== null && Number.isNaN(atDate.getTime())
          ? "Lúc nhận chưa đúng"
          : null;
  const submit = async () => {
    setTried(true);
    if (n === null || why !== null) return;
    const ref = reference.trim();
    const r = await write.run({
      id: o.id,
      req: {
        method,
        amount: n,
        ...(ref === "" ? {} : { reference: ref }),
        ...(atDate === null ? {} : { receivedAt: atDate.toISOString() }),
      },
    });
    if (r.ok) onDone();
  };
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Ghi phiếu thu · ${o.code}`}
      submitLabel="Ghi phiếu thu"
      busy={write.pending}
      dirty={amount !== "" || reference !== "" || at !== ""}
      error={(tried ? why : null) ?? write.message ?? undefined}
      onSubmit={() => void submit()}
    >
      <Field>
        <FieldLabel>Cách thu</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Cách thu"
          value={method}
          onValueChange={(v) => {
            const m = RECORD_METHODS.find((x) => x === v);
            if (m !== undefined) setMethod(m);
          }}
        >
          {RECORD_METHODS.map((m) => (
            <ToggleGroupItem key={m} value={m}>
              {METHOD_TEXT[m]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel htmlFor="thu-so-tien">Số tiền *</FieldLabel>
        <Input
          id="thu-so-tien"
          inputMode="numeric"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
          }}
        />
        <FieldDescription>Còn phải thu {formatMoney(left)}.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="thu-ma">Mã giao dịch / ghi chú</FieldLabel>
        <Input
          id="thu-ma"
          maxLength={MAX_REF}
          value={reference}
          onChange={(e) => {
            setReference(e.target.value);
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="thu-luc">Lúc nhận</FieldLabel>
        <Input
          id="thu-luc"
          type="datetime-local"
          value={at}
          onChange={(e) => {
            setAt(e.target.value);
          }}
        />
        <FieldDescription>Bỏ trống là lúc ghi.</FieldDescription>
      </Field>
      {n !== null && why === null && (
        <p className="rounded-md bg-muted/60 p-2 text-sm">
          COD của đơn tự tính lại: <Money value={o.codAmount} /> → <Money value={codAfter(o.grandTotal, prepaid, n)} />.
        </p>
      )}
    </FormDialog>
  );
}

const hueOf = (ob: RefundObligation): Hue => (ob.status === "paid" ? "green" : ob.status === "waived" ? "gray" : "red");

export function RefundsBlock({ o, can }: { o: Order; can: (p: string) => boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<{ kind: "pay" | "waive"; ob: RefundObligation } | null>(null);
  const list = useQuery({
    queryKey: obligationsKey(o.id),
    queryFn: () => unwrap(listRefundObligations({ query: { orderId: o.id, limit: PAGE } })),
  });
  if (list.isPending) return null;
  if (list.isError && list.data === undefined) {
    return (
      <Section title="Nghĩa vụ hoàn">
        <p className="text-sm text-destructive">{errorMessage(list.error)}</p>
      </Section>
    );
  }
  const items = list.data.items;
  if (items.length === 0) return null;
  const done = () => {
    setOpen(null);
    void qc.invalidateQueries({ queryKey: queryKey(OBLIGATION_TOPIC) });
    void qc.invalidateQueries({ queryKey: paymentsKey(o.id) });
    reloadOrder(qc, o.id);
  };
  const close = () => {
    setOpen(null);
  };
  return (
    <Section title="Nghĩa vụ hoàn">
      <div className="flex min-w-0 flex-col gap-4 text-sm">
        {items.map((ob) => {
          const st = obligationState(ob);
          return (
            <div key={ob.id} className="flex min-w-0 flex-col gap-2" aria-label={`Nghĩa vụ ${SOURCE_TEXT[ob.source]}`}>
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-medium">{SOURCE_TEXT[ob.source]}</span>
                <span className="ml-auto">
                  <StatusBadge hue={hueOf(ob)}>{st.chip}</StatusBadge>
                </span>
              </div>
              <p>
                Phải hoàn <Money value={ob.amount} />, đã chi <Money value={ob.paidAmount} />.
              </p>
              {ob.status === "open" ? (
                <p className="text-destructive">
                  {ob.paidAmount === 0 ? TEXT_NOT_COUNTED : st.note}. Còn phải hoàn <Money value={st.remaining} />.
                </p>
              ) : (
                <p className="break-words text-muted-foreground">{st.note}</p>
              )}
              {ob.status === "open" && (can("cash.refunds.record") || can("cash.refunds.waive")) && (
                <div className="flex flex-wrap gap-2">
                  {can("cash.refunds.record") && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setOpen({ kind: "pay", ob });
                      }}
                    >
                      Ghi phiếu chi
                    </Button>
                  )}
                  {can("cash.refunds.waive") && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOpen({ kind: "waive", ob });
                      }}
                    >
                      Miễn hoàn
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {list.data.nextCursor !== undefined && (
          <p className="text-xs text-muted-foreground">
            Đơn còn nghĩa vụ khác: xem ở{" "}
            <a className="underline" href="/refund-obligations">
              trang Nghĩa vụ hoàn
            </a>
            .
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Nghĩa vụ chỉ đóng khi đã chi đủ hoặc được miễn kèm lý do; chi một phần thì nghĩa vụ vẫn mở.
        </p>
      </div>
      {open?.kind === "pay" && <PayRefundDialog ob={open.ob} onClose={close} onDone={done} />}
      {open?.kind === "waive" && <WaiveRefundDialog ob={open.ob} onClose={close} onDone={done} />}
    </Section>
  );
}

interface DialogProps {
  ob: RefundObligation;
  onClose: () => void;
  onDone: () => void;
}

/** Chi hoàn: số tiền mặc định là số còn phải hoàn; chi một phần được. Máy chủ kiểm lại (409 refund_exceeds_remaining). */
function PayRefundDialog({ ob, onClose, onDone }: DialogProps) {
  const st = obligationState(ob);
  const [amount, setAmount] = useState(String(st.remaining));
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const write = useWriteAction((key, b: { id: string; amount: number; reference: string }) =>
    unwrap(
      payRefundObligation({
        path: { id: b.id },
        body: { amount: b.amount, ...(b.reference === "" ? {} : { reference: b.reference }) },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const n = parseMoney(amount);
  const why =
    n === null || n <= 0
      ? "Nhập số tiền chi (đồng)"
      : n > st.remaining
        ? `Vượt số còn phải hoàn ${formatMoney(st.remaining)}`
        : null;
  const after =
    n === null || why !== null
      ? null
      : n === st.remaining
        ? `Sau khi chi: đã hoàn ${formatMoney(ob.paidAmount + n)}, đóng nghĩa vụ.`
        : `Sau khi chi: đã hoàn ${formatMoney(ob.paidAmount + n)}, còn ${formatMoney(st.remaining - n)}, nghĩa vụ vẫn mở.`;
  const submit = async () => {
    setTried(true);
    if (n === null || why !== null) return;
    const r = await write.run({ id: ob.id, amount: n, reference: reference.trim() });
    if (r.ok) onDone();
  };
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Chi hoàn · ${ob.orderCode ?? ""}`.trim()}
      description={`${ob.paidAmount === 0 ? TEXT_NOT_COUNTED : st.note}. Còn phải hoàn ${formatMoney(st.remaining)}.`}
      submitLabel="Ghi phiếu chi"
      busy={write.pending}
      dirty={reference !== "" || amount !== String(st.remaining)}
      error={(tried ? why : null) ?? write.message ?? undefined}
      onSubmit={() => void submit()}
    >
      <Field>
        <FieldLabel htmlFor="chi-so-tien">Số tiền chi *</FieldLabel>
        <Input
          id="chi-so-tien"
          inputMode="numeric"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
          }}
        />
        <FieldDescription>Còn phải hoàn {formatMoney(st.remaining)}; chi một phần được.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="chi-ma">Mã giao dịch</FieldLabel>
        <Input
          id="chi-ma"
          maxLength={MAX_REF}
          value={reference}
          onChange={(e) => {
            setReference(e.target.value);
          }}
        />
      </Field>
      {after !== null && <p className="rounded-md bg-muted/60 p-2 text-sm">{after}</p>}
    </FormDialog>
  );
}

/** Miễn hoàn: lý do bắt buộc; ghi lịch sử, không xóa nghĩa vụ. */
function WaiveRefundDialog({ ob, onClose, onDone }: DialogProps) {
  const st = obligationState(ob);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const write = useWriteAction((key, b: { id: string; reason: string }) =>
    unwrap(
      waiveRefundObligation({ path: { id: b.id }, body: { reason: b.reason }, headers: { "Idempotency-Key": key } }),
    ),
  );
  const why = reason.trim() === "" ? "Ghi lý do miễn hoàn" : null;
  const submit = async () => {
    setTried(true);
    if (why !== null) return;
    const r = await write.run({ id: ob.id, reason: reason.trim() });
    if (r.ok) onDone();
  };
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Miễn hoàn · ${ob.orderCode ?? ""}`.trim()}
      description={`Đóng nghĩa vụ "không hoàn" ${formatMoney(st.remaining)}. Ghi lịch sử, không xóa. Chính sách mất cọc của shop chưa chốt: CRM không tự miễn; người làm quyết và ghi lý do.`}
      submitLabel="Miễn hoàn"
      danger
      busy={write.pending}
      dirty={reason !== ""}
      error={(tried ? why : null) ?? write.message ?? undefined}
      onSubmit={() => void submit()}
    >
      <Field>
        <FieldLabel htmlFor="mien-ly-do">Lý do *</FieldLabel>
        <Textarea
          id="mien-ly-do"
          maxLength={500}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </Field>
    </FormDialog>
  );
}
