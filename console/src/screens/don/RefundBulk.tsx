// Ghi đã trả nhiều khoản một lần ở danh sách "Cần hoàn khách": thanh nổi "Đã chọn n khoản" và một hộp xác nhận.
// Không có API riêng: gọi lần lượt lệnh ghi của từng khoản, mỗi khoản một khóa chống trùng sinh lúc bấm xác nhận.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { HandCoins, X } from "lucide-react";
import { toast } from "sonner";
import { payRefundObligation, type PayRefundObligationRequest, type RefundObligation } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Money, Popup, PopupBody, PopupFooter, formatCount, isConflict } from "../../shared/khung";
import { ORDER_TOPIC } from "./orderData";
import { PayMethodPick, type PayMethod } from "./refund";
import { TEXT_DEBT_CHANGED, payBody, payable, totalRemaining } from "./refundAccountRules";
import { debtKey, freshDebt } from "./refundKeys";
import { remaining } from "./refundRules";

interface Failed {
  id: string;
  code: string;
  why: string;
}

export function BulkPayBar({
  chosen,
  onPicked,
}: {
  chosen: readonly RefundObligation[];
  onPicked: (ids: ReadonlySet<string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const rows = payable(chosen);
  return (
    <>
      <div
        role="toolbar"
        aria-label="Việc làm với các khoản đã chọn"
        className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-2xl border border-input bg-background p-2 shadow-xl max-md:w-auto md:bottom-16"
      >
        <span className="flex items-center gap-2 pr-2 pl-1 max-md:flex-1">
          <span className="grid h-7 min-w-7 place-items-center rounded-lg bg-primary px-2 font-semibold text-primary-foreground tabular-nums">
            {formatCount(chosen.length)}
          </span>
          <span className="font-semibold">khoản đã chọn</span>
        </span>
        <Button
          variant="ghost"
          className="h-9 text-foreground-mid max-md:h-11 md:order-last"
          onClick={() => {
            onPicked(new Set());
          }}
        >
          <X /> Bỏ chọn
        </Button>
        <span className="h-6 w-px bg-border max-md:h-px max-md:basis-full" aria-hidden />
        <Button
          className="h-9 max-md:h-11 max-md:flex-1"
          disabled={rows.length === 0}
          onClick={() => {
            setOpen(true);
          }}
        >
          <HandCoins /> Ghi đã trả <span className="tabular-nums">({formatCount(rows.length)})</span>
        </Button>
      </div>
      {open && (
        <BulkPayDialog
          rows={rows}
          onPicked={onPicked}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function BulkPayDialog({
  rows: chosen,
  onPicked,
  onClose,
}: {
  rows: readonly RefundObligation[];
  onPicked: (ids: ReadonlySet<string>) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // Các khoản của hộp được ghim lúc mở: danh sách tự đọc lại không làm số khoản, tổng tiền nhảy, và không lặng lẽ đổi tài
  // khoản người ghi đã chuyển tiền vào. Sau một lượt, chỉ còn khoản lỗi; khoản bị từ chối vì vừa đổi (409) được đọc lại
  // và ghim lại đúng một lần, kèm câu báo của khoản đó.
  const [rows, setRows] = useState(chosen);
  const [method, setMethod] = useState<PayMethod>("Chuyển khoản");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState<readonly Failed[]>([]);
  // Khóa của khoản đang gửi: sinh sẵn cho cả lượt lúc bấm xác nhận, useWriteAction giữ nguyên khi tự gửi lại.
  const nextKey = useRef("");
  // Bấm lại cho khoản vừa lỗi với cùng số tiền, cùng cách trả, cùng tài khoản thì giữ khóa cũ: lần trước lỡ đã ghi thì không ghi hai lần.
  const keys = useRef(new Map<string, string>());
  const keyOf = (slot: string) => {
    const key = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, key);
    return key;
  };
  const write = useWriteAction(
    (key, b: { id: string; body: PayRefundObligationRequest }) =>
      unwrap(payRefundObligation({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
    { newKey: () => nextKey.current },
  );
  const noAccount = rows.filter((d) => d.bankAccount === undefined).length;

  // Lần lượt từng khoản, trả đủ phần còn lại; khoản lỗi còn tích và nói lý do, khoản xong thì bỏ tích.
  const payAll = async () => {
    const batch = rows.map((d) => ({
      d,
      key: keyOf(`${d.id}|${method}|${String(remaining(d))}|${d.bankAccount?.id ?? ""}`),
      body: payBody(d, remaining(d), method),
    }));
    setBusy(true);
    setDone(0);
    setFailed([]);
    const errors: Failed[] = [];
    const left: RefundObligation[] = [];
    let ok = 0;
    for (const { d, key, body } of batch) {
      nextKey.current = key;
      const r = await write.run({ id: d.id, body });
      if (r.ok) ok++;
      else if (isConflict(r.error)) {
        errors.push({ id: d.id, code: d.orderCode ?? "", why: TEXT_DEBT_CHANGED });
        // Đọc lỗi thì giữ bản đang ghim: lần bấm sau máy chủ lại từ chối.
        const fresh = await freshDebt(d).catch(() => d);
        if (fresh !== undefined) left.push(fresh);
      } else {
        errors.push({ id: d.id, code: d.orderCode ?? "", why: errorMessage(r.error) });
        left.push(d);
      }
      setDone(ok + errors.length);
    }
    setBusy(false);
    setRows(payable(left));
    setFailed(errors);
    onPicked(new Set(errors.map((x) => x.id)));
    void qc.invalidateQueries({ queryKey: debtKey() });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "list") });
    if (ok > 0) toast.success(`Đã ghi trả tiền ${formatCount(ok)} khoản`);
    if (errors.length === 0) onClose();
    else toast.error(`${formatCount(errors.length)} khoản chưa ghi được, vẫn còn tích`);
  };

  return (
    <Popup
      icon={HandCoins}
      title="Đã trả tiền cho khách"
      text="Bấm sau khi đã đưa tiền hoặc chuyển khoản đủ từng khoản. CRM không tự chuyển tiền."
      busy={busy}
      onClose={onClose}
    >
      <PopupBody>
        <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
          <div className="min-w-0">
            <div className="font-semibold tabular-nums">{formatCount(rows.length)} khoản</div>
            <div className="text-xs text-foreground-mid">Mỗi khoản ghi trả đủ phần còn phải hoàn</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-xs text-foreground-mid">Tổng trả khách</div>
            <Money value={totalRemaining(rows)} className="font-semibold" />
          </div>
        </div>
        <PayMethodPick value={method} disabled={busy} onChange={setMethod} />
        {method === "Chuyển khoản" && (
          <p className="text-xs text-foreground-mid">
            Phiếu chi của từng khoản ghi kèm tài khoản đang lưu của khách đó.
            {noAccount > 0 &&
              ` ${formatCount(noAccount)} khoản chưa có tài khoản: vẫn ghi được, phiếu không kèm tài khoản.`}
          </p>
        )}
        {busy && (
          <p role="status" className="text-foreground-mid tabular-nums">
            Đang ghi {formatCount(done)}/{formatCount(rows.length)} khoản…
          </p>
        )}
        {failed.length > 0 && (
          <div role="alert" className="rounded-lg border border-st-red-line bg-st-red-bg px-3 py-2 text-st-red-fg">
            <p className="font-semibold">{formatCount(failed.length)} khoản chưa ghi được, vẫn còn tích</p>
            <ul className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto">
              {failed.map((x) => (
                <li key={x.id}>
                  <span className="font-semibold tabular-nums">Đơn {x.code}</span>: {x.why}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopupBody>
      <PopupFooter
        confirm={`Ghi đã trả ${formatCount(rows.length)} khoản`}
        icon={HandCoins}
        busy={busy}
        disabled={rows.length === 0}
        onCancel={onClose}
        onConfirm={() => void payAll()}
      />
    </Popup>
  );
}
