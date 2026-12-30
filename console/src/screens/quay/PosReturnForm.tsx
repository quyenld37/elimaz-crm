// Phiếu trả hàng tại quầy lập từ một hóa đơn (docs/plan/kenh-ban.md, việc A5): chọn món và số trả, phí trả hàng, tiền trả
// khách, hình thức trả. Lưu là một lệnh ghi: nhập lại kho, chi hoàn, gắn ca. Lưu xong có nút đổi hàng "Bán món mới cho
// khách này". Tiền hiện trước tính bằng returnMoney.ts; máy chủ tính lại.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { Banknote, CircleCheck, Landmark, ShoppingBag, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createPosReturn,
  type CreatePosReturnRequest,
  type PosBill,
  type PosRefundMethod,
  type PosReturn,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import {
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Money,
  MoneyInput,
  PERM,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  formatCount,
  formatMoney,
  parseMoney,
  usePerms,
} from "../../shared/khung";
import { Goods, NEW_BILL_PATH, POS_KEYS, SHIFT_KEY, billQuery, shiftQuery } from "./billParts";
import { exchangeBill, loadBills, saveBills } from "./bills";
import { posErrorText } from "./posErrors";
import { TEXT_ASK_SHIFT } from "./PosBottom";
import { Method } from "./PosPay";
import { returnErrorText, returnMoney, returnableQty } from "./returnMoney";
import { shiftStale } from "./shiftMoney";

export function PosReturnForm({ bill, onClose }: { bill: PosBill; onClose: () => void }) {
  // Chốt hóa đơn lúc mở phiếu: lưu xong hóa đơn tải lại, số đã trả đổi, nhưng phiếu đang hiện phải giữ nguyên.
  // Máy chủ từ chối thì nạp số mới (người khác vừa trả) để sửa tại chỗ.
  const [sold, setSold] = useState(bill);
  const client = useQueryClient();
  const now = useNow();
  const canShift = usePerms().can(PERM.posShift);
  const shiftQ = useQuery(shiftQuery);
  const [qtys, setQtys] = useState<readonly string[]>(() => sold.lines.map(() => ""));
  const [feeText, setFeeText] = useState("");
  const [method, setMethod] = useState<PosRefundMethod>("cash");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [saved, setSaved] = useState<PosReturn | null>(null);
  const write = useWriteAction((key, body: CreatePosReturnRequest) =>
    unwrap(createPosReturn({ body, headers: { "Idempotency-Key": key } })),
  );

  const who = sold.customerName === "" ? "Khách lẻ" : sold.customerName;
  if (saved !== null) return <Saved ret={saved} onClose={onClose} />;

  const money = returnMoney(sold.lines, qtys, feeText.trim() === "" ? 0 : parseMoney(feeText));
  const shift = shiftQ.data?.shift;
  const shiftProblem =
    shift === null
      ? "Chưa mở ca nên chưa trả hàng được: tiền trả khách phải ghi vào một ca."
      : shift !== undefined && shiftStale(shift.openedAt, now)
        ? "Ca hôm trước chưa kết nên chưa trả hàng được."
        : null;
  const blocked = returnableQty(sold.lines) === 0 || shift === undefined || shiftProblem !== null;
  const dirty = qtys.some((t) => t.trim() !== "") || feeText !== "" || note !== "";

  const save = async () => {
    setTouched(true);
    if (blocked || money.error !== undefined || write.pending) return;
    const body: CreatePosReturnRequest = {
      saleId: sold.id,
      lines: sold.lines.flatMap((l, i) => {
        const qty = money.lines[i]?.qty ?? 0;
        return qty > 0 ? [{ saleLineId: l.id, qty }] : [];
      }),
      fee: money.fee,
      refundAmount: money.refund,
      method,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
    };
    const r = await write.run(body);
    void client.invalidateQueries({ queryKey: queryKey(POS_KEYS.sales) });
    void client.invalidateQueries({ queryKey: queryKey(POS_KEYS.returns) });
    void client.invalidateQueries({ queryKey: SHIFT_KEY });
    if (!r.ok) {
      failToast("Chưa lưu được phiếu trả", posErrorText(r.error));
      const fresh = await client.query({ ...billQuery(sold.id), staleTime: 0 }).catch(() => undefined);
      if (fresh !== undefined) setSold(fresh);
      return;
    }
    void client.invalidateQueries({ queryKey: queryKey("catalog.changed", "variant-search") });
    toast.success(`Đã lưu phiếu trả ${r.data.code}`, {
      description: `Trả khách ${formatMoney(r.data.refundAmount)}, hàng đã nhập lại kho.`,
    });
    setSaved(r.data);
  };

  return (
    <Popup
      icon={Undo2}
      size="lg"
      title={`Trả hàng hóa đơn ${sold.code}`}
      text={`${who}. Hàng nhận tại quầy, nhập lại kho ngay khi lưu.`}
      busy={write.pending}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody>
        {returnableQty(sold.lines) === 0 ? (
          <PopupError>Hóa đơn đã trả hết, không lập thêm phiếu trả được.</PopupError>
        ) : shift === undefined ? (
          shiftQ.isError ? (
            <ErrorBlock error={shiftQ.error} what="ca làm việc" onRetry={() => void shiftQ.refetch()} />
          ) : (
            <LoadingLines />
          )
        ) : (
          <>
            {shiftProblem !== null && (
              <div className="flex flex-col gap-2 rounded-lg border border-st-amber-line bg-st-amber-bg p-3">
                <p className="text-sm font-medium text-st-amber-fg">{shiftProblem}</p>
                {canShift ? (
                  <Button variant="outline" className="h-10 self-start max-md:h-11" asChild>
                    <Link to={NEW_BILL_PATH}>Sang màn Bán lẻ để {shift === null ? "mở ca" : "kết ca cũ"}</Link>
                  </Button>
                ) : (
                  <p className="text-sm text-st-amber-fg">{TEXT_ASK_SHIFT}</p>
                )}
              </div>
            )}
            <ul className="flex flex-col divide-y rounded-lg border">
              {sold.lines.map((l, i) => {
                const left = l.qty - l.returnedQty;
                const m = money.lines[i];
                return (
                  <li key={l.id} className="flex flex-wrap items-start gap-3 p-3">
                    <div className="min-w-48 flex-1">
                      <Goods l={l} />
                      <p className="mt-1 text-xs text-foreground-mid tabular-nums">
                        Đã mua {formatCount(l.qty)} · Đã trả {formatCount(l.returnedQty)} · Còn trả được{" "}
                        {formatCount(left)}
                      </p>
                    </div>
                    <Field className="w-28 gap-1" data-invalid={m?.error !== undefined}>
                      <FieldLabel htmlFor={`quay-tra-${l.id}`}>Số trả lần này</FieldLabel>
                      <Input
                        id={`quay-tra-${l.id}`}
                        aria-label={`Số trả ${l.name} ${l.color} ${l.size}`}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        className="h-9 text-right tabular-nums max-md:h-11"
                        disabled={write.pending || left === 0 || blocked}
                        aria-invalid={m?.error !== undefined}
                        value={qtys[i] ?? ""}
                        onChange={(e) => {
                          setQtys((old) => old.map((t, n) => (n === i ? e.target.value : t)));
                        }}
                      />
                    </Field>
                    <div className="w-28 pt-6 text-right">
                      <Money value={m?.refund ?? 0} className="text-sm font-semibold" />
                    </div>
                    {m?.error !== undefined && (
                      <p role="alert" className="w-full text-sm text-destructive">
                        {m.error === "exceeds"
                          ? left === 0
                            ? "Món này đã trả hết."
                            : `Chỉ còn trả được ${formatCount(left)}.`
                          : "Số trả phải là số nguyên từ 0."}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field className="gap-1.5" data-invalid={money.error === "fee" || money.error === "fee_exceeds"}>
                <FieldLabel htmlFor="quay-phi-tra">Phí trả hàng</FieldLabel>
                <MoneyInput
                  id="quay-phi-tra"
                  label="Phí trả hàng"
                  placeholder="VD: 20.000. Để trống là 0"
                  value={feeText}
                  disabled={write.pending || blocked}
                  invalid={money.error === "fee" || money.error === "fee_exceeds"}
                  onChange={setFeeText}
                />
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="text-small font-semibold text-foreground-mid">Hình thức trả</span>
                <div className="grid grid-cols-2 gap-2">
                  <Method
                    icon={<Banknote />}
                    label="Tiền mặt"
                    on={method === "cash"}
                    disabled={write.pending || blocked}
                    onToggle={() => {
                      setMethod("cash");
                    }}
                  />
                  <Method
                    icon={<Landmark />}
                    label="Chuyển khoản"
                    on={method === "bank_transfer"}
                    disabled={write.pending || blocked}
                    onToggle={() => {
                      setMethod("bank_transfer");
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg bg-muted p-3">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-foreground-mid">Trả lại ({formatCount(money.qty)} món)</span>
                <Money value={money.goods} />
              </div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-foreground-mid">Phí trả hàng</span>
                <Money value={-money.fee} />
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t pt-2">
                <span className="text-base font-semibold">Tiền trả khách</span>
                <Money value={money.refund} className="text-big font-bold tracking-tight" />
              </div>
            </div>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="quay-ghi-chu-tra">Ghi chú</FieldLabel>
              <Textarea
                id="quay-ghi-chu-tra"
                rows={2}
                placeholder="Lý do trả, tình trạng hàng"
                maxLength={500}
                disabled={write.pending || blocked}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </Field>
            <LockedItems items={["Bắt buộc đổi hàng", "Số ngày được trả", "Thu hồi điểm"]} />
            {touched && money.error !== undefined && money.error !== "lines" && (
              <PopupError>{returnErrorText(money.error)}</PopupError>
            )}
            {write.error !== null && <PopupError>{posErrorText(write.error)}</PopupError>}
          </>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Lưu phiếu trả"
        icon={Undo2}
        busy={write.pending}
        disabled={blocked}
        onCancel={onClose}
        onConfirm={() => {
          void save();
        }}
      />
    </Popup>
  );
}

/** Lưu xong: báo số tiền trả khách và cho đổi hàng ngay. */
function Saved({ ret, onClose }: { ret: PosReturn; onClose: () => void }) {
  const perms = usePerms();
  const navigate = useNavigate();
  const shift = useQuery(shiftQuery).data?.shift;
  // Tiền trả hàng chỉ trừ được vào hóa đơn cùng ca: máy chủ từ chối phiếu của ca khác.
  const swap = perms.can(PERM.posSell) && ret.refundAmount > 0;
  const sameShift = shift?.id === ret.shiftId;
  const exchange = () => {
    const customer = {
      id: ret.customerId ?? "",
      code: ret.customerCode ?? "",
      name: ret.customerName,
      // Người không được xem đủ SĐT nhận số đã che: đã có hồ sơ khách nên để trống.
      phone: ret.customerPhone?.includes("*") === true ? "" : (ret.customerPhone ?? ""),
    };
    const credit = { returnId: ret.id, code: ret.code, amount: ret.refundAmount };
    // Hóa đơn đang mở lưu trên máy theo người đăng nhập (bills.ts): tên, SĐT khách không đi qua đường link.
    saveBills(exchangeBill(loadBills(perms.userId), credit, customer), perms.userId);
    void navigate(NEW_BILL_PATH);
  };
  return (
    <Popup
      icon={CircleCheck}
      title={`Đã lưu phiếu trả ${ret.code}`}
      text="Hàng đã nhập lại kho, tiền trả đã ghi vào ca đang mở."
      onClose={onClose}
    >
      <PopupBody>
        <div className="flex items-baseline justify-between gap-3 rounded-lg bg-muted p-3">
          <span className="text-sm font-semibold">
            Trả khách bằng {ret.method === "cash" ? "tiền mặt" : "chuyển khoản"}
          </span>
          <Money value={ret.refundAmount} className="text-big font-bold tracking-tight" />
        </div>
        {swap && shift !== undefined && !sameShift && (
          <p className="text-sm font-medium text-st-amber-fg">
            Phiếu trả này thuộc ca khác ca đang mở nên không trừ tiền vào hóa đơn mới được.
          </p>
        )}
        {swap && sameShift && (
          <p className="text-sm text-foreground-mid">
            Khách đổi món khác thì khoan đưa tiền: bấm Bán món mới cho khách này. Hóa đơn mới có sẵn khách và dòng Trừ
            tiền trả hàng; khách chỉ trả thêm phần chênh, món mới rẻ hơn thì trả lại khách phần thừa.
          </p>
        )}
      </PopupBody>
      <PopupFooter
        cancel="Đóng"
        {...(swap && sameShift ? { confirm: "Bán món mới cho khách này", icon: ShoppingBag, onConfirm: exchange } : {})}
        onCancel={onClose}
      />
    </Popup>
  );
}
