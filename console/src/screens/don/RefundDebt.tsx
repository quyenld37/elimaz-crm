// Khoản cần hoàn khách: thẻ trên chi tiết đơn, hộp "Đã trả" và "Không hoàn". Máy chỉ ghi khoản phải hoàn; nhân viên tự
// chuyển tiền rồi ghi lại ở đây.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Ban, HandCoins } from "lucide-react";
import { toast } from "sonner";
import {
  listRefundObligations,
  payRefundObligation,
  waiveRefundObligation,
  type PayRefundObligationRequest,
  type RefundObligation,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  ErrorBlock,
  Money,
  MoneyInput,
  PERM,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  isConflict,
  moneyInput,
  parseMoney,
  usePerms,
} from "../../shared/khung";
import { failToast } from "./orderActions";
import { ORDER_TOPIC, reloadOrder } from "./orderData";
import { PayMethodPick, type PayMethod } from "./refund";
import { AccountLine } from "./RefundAccount";
import { accountLabel } from "../../shared/customerBank";
import { TEXT_DEBT_CHANGED, payBody } from "./refundAccountRules";
import { DEBT_REFRESH, debtKey, freshDebt } from "./refundKeys";
import { DEBT_REASON, payProblem, remaining } from "./refundRules";

export { DEBT_REFRESH, debtKey };

function reload(qc: QueryClient, orderId: string) {
  void qc.invalidateQueries({ queryKey: debtKey() });
  void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "list") });
  reloadOrder(qc, orderId);
}

/** Thẻ "Cần hoàn khách" của một đơn; không còn khoản nào thì không hiện. */
export function OrderDebts({ orderId }: { orderId: string }) {
  const { can } = usePerms();
  const q = useQuery({
    queryKey: debtKey("order", orderId),
    enabled: can(PERM.refundRead),
    refetchInterval: DEBT_REFRESH,
    queryFn: () => unwrap(listRefundObligations({ query: { orderId, status: "open", limit: 100 } })),
  });
  if (!can(PERM.refundRead)) return null;
  if (q.data === undefined) {
    return q.isError ? (
      <Section title="Cần hoàn khách">
        <ErrorBlock error={q.error} what="khoản cần hoàn khách" onRetry={() => void q.refetch()} />
      </Section>
    ) : null;
  }
  const items = q.data.items;
  if (items.length === 0) return null;
  return (
    <Section title="Cần hoàn khách" className="flex flex-col gap-3">
      <Money
        value={items.reduce((n, d) => n + remaining(d), 0)}
        className="text-big font-bold tracking-tight text-destructive [&>span]:ml-1 [&>span]:text-base"
      />
      <ul className="flex flex-col divide-y border-t">
        {items.map((d) => (
          <li key={d.id} className="flex flex-col gap-2 pt-3 not-last:pb-3">
            <div className="flex justify-between gap-3">
              <span className="min-w-0">
                {DEBT_REASON[d.source]}
                {d.paidAmount > 0 && (
                  <span className="block text-xs text-muted-foreground">
                    Đã hoàn <Money value={d.paidAmount} />
                  </span>
                )}
              </span>
              <Money value={remaining(d)} className="font-semibold" />
            </div>
            <AccountLine d={d} />
            <DebtButtons d={d} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Nút của một khoản đang mở, theo quyền. */
export function DebtButtons({ d }: { d: RefundObligation }) {
  const { can } = usePerms();
  const [job, setJob] = useState<"pay" | "waive" | null>(null);
  const close = () => {
    setJob(null);
  };
  const pay = can(PERM.refundRecord);
  const waive = can(PERM.refundWaive);
  if (d.status !== "open" || (!pay && !waive)) return null;
  return (
    <>
      <span className="flex flex-wrap gap-2">
        {pay && (
          <Button
            className="h-9 max-md:h-11"
            onClick={() => {
              setJob("pay");
            }}
          >
            Đã trả khách
          </Button>
        )}
        {waive && (
          <Button
            variant="outline"
            className="h-9 max-md:h-11"
            onClick={() => {
              setJob("waive");
            }}
          >
            Không hoàn
          </Button>
        )}
      </span>
      {job === "pay" && <PayDebt d={d} onClose={close} />}
      {job === "waive" && <WaiveDebt d={d} onClose={close} />}
    </>
  );
}

function Brief({ d }: { d: RefundObligation }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div className="min-w-0">
        <div className="font-semibold tabular-nums">Đơn {d.orderCode}</div>
        <div className="text-xs text-foreground-mid">{DEBT_REASON[d.source]}</div>
      </div>
      <div className="shrink-0 text-right">
        <div className="text-xs text-foreground-mid">Cần hoàn khách</div>
        <Money value={remaining(d)} className="font-semibold" />
      </div>
    </div>
  );
}

function PayDebt({ d, onClose }: { d: RefundObligation; onClose: () => void }) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<PayMethod>("Chuyển khoản");
  const [text, setText] = useState(moneyInput(remaining(d)));
  // Tài khoản trong hộp luôn được ghim: lúc mở hộp là tài khoản người ghi đã chuyển tiền vào, danh sách tự đọc lại không
  // được lặng lẽ đổi nó. Khách vừa đổi tài khoản thì máy chủ từ chối (409): hộp báo một câu, đọc lại khoản hoàn và ghim
  // lại đúng một lần tài khoản vừa đọc, để người ghi xem lại rồi bấm lại. Khách lại đổi thì lại 409, lại một lần xem.
  const [account, setAccount] = useState(d.bankAccount);
  const [reading, setReading] = useState(false);
  // Đọc lại xong mà khoản không còn mở thì hộp đã đóng theo dòng: câu báo chuyển sang toast.
  const open = useRef(true);
  useEffect(
    () => () => {
      open.current = false;
    },
    [],
  );
  const amount = parseMoney(text) ?? 0;
  const problem = payProblem(d, amount);
  const write = useWriteAction((key, body: PayRefundObligationRequest) =>
    unwrap(
      payRefundObligation({
        path: { id: d.id },
        body,
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const busy = write.pending || reading;
  const pay = async () => {
    const r = await write.run(payBody({ ...d, bankAccount: account }, amount, method));
    if (r.ok) {
      reload(qc, d.orderId);
      toast.success(`Đã ghi trả tiền cho khách, đơn ${d.orderCode ?? ""}`);
      onClose();
      return;
    }
    if (!isConflict(r.error)) {
      reload(qc, d.orderId);
      failToast("Chưa ghi được khoản hoàn", r.error);
      return;
    }
    setReading(true);
    reload(qc, d.orderId);
    // Đọc thẳng khoản hoàn (không chờ danh sách trên màn): ghim đúng bản vừa đọc. Đọc lỗi thì giữ bản đang ghim, lần
    // bấm sau máy chủ lại từ chối.
    const fresh = await freshDebt(d).catch(() => undefined);
    if (!open.current) {
      toast.error(TEXT_DEBT_CHANGED);
      return;
    }
    if (fresh !== undefined) setAccount(fresh.bankAccount);
    setReading(false);
  };
  return (
    <Popup
      icon={HandCoins}
      title="Đã trả tiền cho khách"
      text="Bấm sau khi đã đưa tiền hoặc chuyển khoản. CRM không tự chuyển tiền."
      busy={busy}
      onClose={onClose}
    >
      <PopupBody>
        <Brief d={d} />
        <Field className="gap-2" data-invalid={problem !== undefined}>
          <FieldLabel htmlFor="so-tien-da-tra">Số tiền đã trả</FieldLabel>
          <MoneyInput
            id="so-tien-da-tra"
            label="Số tiền đã trả"
            placeholder="0"
            value={text}
            disabled={busy}
            invalid={problem !== undefined}
            onChange={setText}
          />
          {problem !== undefined ? (
            <FieldError>{problem}</FieldError>
          ) : (
            amount < remaining(d) && (
              <p className="text-xs text-foreground-mid">
                Còn <Money value={remaining(d) - amount} /> vẫn nằm ở Cần hoàn khách. Shop giữ lại thì bấm Không hoàn và
                ghi lý do.
              </p>
            )
          )}
        </Field>
        <PayMethodPick value={method} disabled={busy} onChange={setMethod} />
        {method === "Chuyển khoản" && account !== undefined && (
          <p className="text-xs text-foreground-mid">
            Phiếu chi ghi kèm tài khoản đã chuyển: <span className="tabular-nums">{accountLabel(account)}</span>,{" "}
            {account.accountHolder}.
          </p>
        )}
        {write.message !== null && (
          <PopupError>{isConflict(write.error) ? TEXT_DEBT_CHANGED : write.message}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Ghi đã trả"
        icon={HandCoins}
        busy={busy}
        disabled={problem !== undefined}
        onCancel={onClose}
        onConfirm={() => void pay()}
      />
    </Popup>
  );
}

function WaiveDebt({ d, onClose }: { d: RefundObligation; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const write = useWriteAction((key, text: string) =>
    unwrap(waiveRefundObligation({ path: { id: d.id }, body: { reason: text }, headers: { "Idempotency-Key": key } })),
  );
  return (
    <Popup
      icon={Ban}
      tone="danger"
      title="Không hoàn khoản này"
      text="Shop giữ lại số tiền, ví dụ khách đồng ý chịu phí ship"
      busy={write.pending}
      dirty={reason.trim() !== ""}
      onClose={onClose}
    >
      <PopupBody>
        <Brief d={d} />
        <Field className="gap-2">
          <FieldLabel htmlFor="ly-do-khong-hoan">Lý do</FieldLabel>
          <Textarea
            id="ly-do-khong-hoan"
            placeholder="VD: Khách đồng ý chịu phí ship"
            rows={2}
            maxLength={1000}
            disabled={write.pending}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
          />
        </Field>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Không hoàn"
        icon={Ban}
        danger
        busy={write.pending}
        disabled={reason.trim() === ""}
        onCancel={onClose}
        onConfirm={() =>
          void write.run(reason.trim()).then((r) => {
            reload(qc, d.orderId);
            if (!r.ok) {
              failToast("Chưa đóng được khoản hoàn", r.error);
              return;
            }
            toast.success(`Đã đóng khoản hoàn, đơn ${d.orderCode ?? ""}`);
            onClose();
          })
        }
      />
    </Popup>
  );
}
