// Ba việc còn lại của tab Ca làm việc ở màn Bán lẻ (docs/plan/kenh-ban.md, việc A6): Thêm chi phí khác, Kết ca, Lịch sử
// kết ca. Số tiền tính bằng shiftMoney.ts; mỗi lệnh ghi đi qua useWriteAction, có khóa chống ghi trùng.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { History, LockKeyhole, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  addPosShiftExpense,
  closePosShift,
  getPosShift,
  listPosShifts,
  type AddPosShiftExpenseRequest,
  type ClosePosShiftRequest,
  type PosShift,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  failToast,
  formatCount,
  formatDateTime,
  formatMoney,
  parseMoney,
} from "../../shared/khung";
import { POS_KEYS, SHIFT_KEY, SHIFT_REPORT_PATH } from "./billParts";
import { posErrorText } from "./posErrors";
import { Row } from "./PosPay";
import { closeCheck, closeErrorText, expenseAmount, shiftCash } from "./shiftMoney";
import { ShiftTable, Variance } from "./ShiftTable";

export type ShiftJob = "expense" | "close" | "history";

const summaryKey = (id: string) => queryKey(POS_KEYS.shifts, "summary", id);

export function ShiftJobs({
  job,
  shift,
  openBills,
  onClose,
}: {
  job: ShiftJob;
  /** Ca đang mở; Lịch sử kết ca xem được cả khi chưa mở ca. */
  shift: PosShift | null;
  /** Số hóa đơn đang mở còn món chưa lưu. */
  openBills: number;
  onClose: () => void;
}) {
  if (job === "history") return <HistoryPopup onClose={onClose} />;
  if (shift === null) return null;
  return job === "expense" ? (
    <ExpensePopup shift={shift} onClose={onClose} />
  ) : (
    <ClosePopup shift={shift} openBills={openBills} onClose={onClose} />
  );
}

function ExpensePopup({ shift, onClose }: { shift: PosShift; onClose: () => void }) {
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const write = useWriteAction((key, { shiftId, ...body }: AddPosShiftExpenseRequest & { shiftId: string }) =>
    unwrap(addPosShiftExpense({ path: { id: shiftId }, body, headers: { "Idempotency-Key": key } })),
  );
  const amount = expenseAmount(parseMoney(text));
  const noReason = reason.trim() === "";
  const submit = async () => {
    setTouched(true);
    if (amount === null || noReason || write.pending) return;
    const r = await write.run({ shiftId: shift.id, amount, reason: reason.trim() });
    void client.invalidateQueries({ queryKey: SHIFT_KEY });
    void client.invalidateQueries({ queryKey: summaryKey(shift.id) });
    if (!r.ok) {
      failToast("Chưa ghi được chi phí", posErrorText(r.error));
      return;
    }
    toast.success("Đã ghi chi phí", {
      description: `${reason.trim()}: ${formatMoney(amount)}, trừ vào tiền mặt trong ca.`,
    });
    onClose();
  };
  return (
    <Popup
      icon={ReceiptText}
      title="Thêm chi phí khác"
      text="Tiền mặt lấy từ két để chi việc của cửa hàng. Trừ vào tiền mặt trong ca."
      busy={write.pending}
      dirty={text !== "" || reason !== ""}
      onClose={onClose}
    >
      <PopupBody
        onEnter={() => {
          void submit();
        }}
      >
        <Field className="gap-1.5" data-invalid={touched && amount === null}>
          <FieldLabel htmlFor="quay-chi-phi">Số tiền</FieldLabel>
          <MoneyInput
            id="quay-chi-phi"
            label="Số tiền chi phí"
            placeholder="VD: 35.000"
            value={text}
            disabled={write.pending}
            invalid={touched && amount === null}
            onChange={setText}
          />
          {touched && amount === null && (
            <p className="text-sm text-destructive">Gõ số tiền lớn hơn 0, ví dụ 35.000.</p>
          )}
        </Field>
        <TextField
          id="quay-ly-do-chi"
          label="Lý do"
          placeholder="VD: mua túi, trả tiền ship hộ"
          maxLength={200}
          disabled={write.pending}
          value={reason}
          error={touched && noReason ? "Ghi lý do chi." : undefined}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
        {write.error !== null && <PopupError>{posErrorText(write.error)}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Ghi chi phí"
        icon={ReceiptText}
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() => {
          void submit();
        }}
      />
    </Popup>
  );
}

function ClosePopup({ shift, openBills, onClose }: { shift: PosShift; openBills: number; onClose: () => void }) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: summaryKey(shift.id),
    staleTime: 0,
    queryFn: () => unwrap(getPosShift({ path: { id: shift.id } })),
  });
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const write = useWriteAction((key, { shiftId, ...body }: ClosePosShiftRequest & { shiftId: string }) =>
    unwrap(closePosShift({ path: { id: shiftId }, body, headers: { "Idempotency-Key": key } })),
  );
  const sum = q.data;
  const cash = sum === undefined ? undefined : shiftCash({ openingCash: sum.shift.openingCash, ...sum.totals });
  const check = closeCheck(cash?.expected ?? 0, text.trim() === "" ? null : parseMoney(text), note);
  // Đang đọc lại số (sau khi máy chủ báo số vừa đổi) thì chưa cho kết: số trên màn có thể đã cũ.
  const ready = cash !== undefined && !q.isFetching;

  const submit = async () => {
    setTouched(true);
    if (!ready || check.error !== undefined || check.counted === null || write.pending) return;
    const r = await write.run({
      shiftId: shift.id,
      countedCash: check.counted,
      expectedCash: cash.expected,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
    });
    void client.invalidateQueries({ queryKey: queryKey(POS_KEYS.shifts) });
    if (!r.ok) {
      void client.invalidateQueries({ queryKey: SHIFT_KEY });
      failToast("Chưa kết được ca", posErrorText(r.error));
      return;
    }
    client.setQueryData(SHIFT_KEY, { shift: null });
    toast.success("Đã kết ca", {
      description:
        check.variance === 0
          ? `Bàn giao ${formatMoney(check.counted)}, khớp với máy tính.`
          : `Bàn giao ${formatMoney(check.counted)}, chênh lệch ${formatMoney(check.variance ?? 0)}.`,
      duration: 10_000,
    });
    onClose();
  };

  return (
    <Popup
      icon={LockKeyhole}
      tone="warning"
      size="md"
      title="Kết ca"
      text={`Ca mở ${formatDateTime(shift.openedAt)}. Đếm tiền mặt trong két rồi nhập số đếm được. Ca đã kết thì không sửa.`}
      busy={write.pending}
      dirty={text !== "" || note !== ""}
      onClose={onClose}
    >
      <PopupBody>
        {sum === undefined || cash === undefined ? (
          q.isError ? (
            <ErrorBlock error={q.error} what="số tiền của ca" onRetry={() => void q.refetch()} />
          ) : (
            <LoadingLines n={6} />
          )
        ) : (
          <>
            {openBills > 0 && (
              <p
                role="alert"
                className="rounded-lg border border-st-amber-line bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg"
              >
                Còn {formatCount(openBills)} hóa đơn đang mở chưa lưu. Kết ca bây giờ thì các hóa đơn đó không tính vào
                ca này. Vẫn muốn kết thì bấm Vẫn kết ca.
              </p>
            )}
            <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
              <Row label="Tiền đầu ca">
                <Money value={sum.shift.openingCash} className="text-sm" />
              </Row>
              <Row label={`Tiền mặt bán được (${formatCount(sum.totals.saleCount)} hóa đơn)`}>
                <Money value={sum.totals.cashSales} className="text-sm" />
              </Row>
              <Row label="Chuyển khoản">
                <Money value={sum.totals.bankSales} className="text-sm" />
              </Row>
              <Row label="Trả hàng bằng tiền mặt">
                <Money value={-sum.totals.cashRefunds} className="text-sm" />
              </Row>
              <Row label="Chi phí khác">
                <Money value={-sum.totals.expenses} className="text-sm" />
              </Row>
              <div className="flex items-baseline justify-between gap-3 border-t pt-2">
                <span className="text-base font-semibold">Tiền mặt cuối ca phải có</span>
                <Money value={cash.expected} className="text-big font-bold tracking-tight" />
              </div>
            </div>
            <Field className="gap-1.5" data-invalid={touched && check.error === "counted"}>
              <FieldLabel htmlFor="quay-ban-giao">Tiền bàn giao thực tế</FieldLabel>
              <MoneyInput
                id="quay-ban-giao"
                label="Tiền bàn giao thực tế"
                placeholder="Số tiền mặt đếm được trong két"
                value={text}
                disabled={write.pending}
                invalid={touched && check.error === "counted"}
                onChange={setText}
              />
              {touched && check.error === "counted" && (
                <p className="text-sm text-destructive">{closeErrorText("counted")}</p>
              )}
            </Field>
            {check.variance !== null && (
              <Row label="Chênh lệch" strong>
                <Variance value={check.variance} className="text-base font-semibold" />
              </Row>
            )}
            <Field className="gap-1.5" data-invalid={touched && check.error === "note"}>
              <FieldLabel htmlFor="quay-ghi-chu-ca">
                Ghi chú{check.variance !== null && check.variance !== 0 && " (bắt buộc vì tiền lệch)"}
              </FieldLabel>
              <Textarea
                id="quay-ghi-chu-ca"
                rows={2}
                maxLength={500}
                placeholder="Lý do lệch tiền, việc cần bàn giao cho ca sau"
                disabled={write.pending}
                aria-invalid={touched && check.error === "note"}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
              {touched && check.error === "note" && (
                <p role="alert" className="text-sm text-destructive">
                  {closeErrorText("note")}
                </p>
              )}
            </Field>
            {write.error !== null && <PopupError>{posErrorText(write.error)}</PopupError>}
          </>
        )}
      </PopupBody>
      <PopupFooter
        confirm={openBills > 0 ? "Vẫn kết ca" : "Kết ca"}
        icon={LockKeyhole}
        busy={write.pending}
        disabled={!ready}
        focusCancel
        onCancel={onClose}
        onConfirm={() => {
          void submit();
        }}
      />
    </Popup>
  );
}

const HISTORY = { limit: 20 };

function HistoryPopup({ onClose }: { onClose: () => void }) {
  const q = useQuery({
    queryKey: queryKey(POS_KEYS.shifts, "closed", HISTORY, ""),
    queryFn: () => unwrap(listPosShifts({ query: HISTORY })),
  });
  const rows = q.data?.items ?? [];
  return (
    <Popup icon={History} size="lg" title="Lịch sử kết ca" text="Các ca đã kết, mới nhất trước." onClose={onClose}>
      <PopupBody className="p-0">
        {q.data === undefined ? (
          q.isError ? (
            <ErrorBlock error={q.error} what="lịch sử kết ca" onRetry={() => void q.refetch()} />
          ) : (
            <div className="p-5">
              <LoadingLines n={6} />
            </div>
          )
        ) : rows.length === 0 ? (
          <EmptyBlock title="Chưa có ca nào kết" text="Kết ca xong thì ca hiện ở đây." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <ShiftTable rows={rows} />
            </div>
            <p className="px-5 pb-4 text-sm text-foreground-mid">
              {q.data.nextCursor !== undefined && `Đang hiện ${formatCount(rows.length)} ca gần nhất, còn ca cũ hơn. `}
              <Link to={SHIFT_REPORT_PATH} className="font-medium text-primary-strong hover:underline">
                Xem đủ ở Báo cáo kết ca
              </Link>
            </p>
          </>
        )}
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
    </Popup>
  );
}
