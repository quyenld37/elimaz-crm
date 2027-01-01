// Tài khoản ngân hàng nhận tiền hoàn của khách trên dòng "Cần hoàn khách": xem dạng che, thêm, sửa, xem số đầy đủ.
// Số đầy đủ chỉ nằm trong state của hộp: đóng hộp hay hết 60 giây là mất, không vào bộ nhớ đệm của danh sách.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Eye, Landmark, MessageCircle, MessageCircleOff, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  putCustomerBankAccount,
  putRefundBankAccount,
  revealRefundBankAccount,
  type CustomerBankAccountInput,
  type RefundObligation,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import {
  BankField,
  INPUT,
  PERM,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  RevealPopup,
  TextField,
  formatDate,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { shortTime } from "../../shared";
import { bankOf } from "../../shared/nganHang";
import { failToast } from "./orderActions";
import { debtKey } from "./refundKeys";
import {
  accountInput,
  accountLabel,
  accountProblems,
  askMessage,
  digits,
  type AccountDraft,
} from "./refundAccountRules";

/** Tài khoản của khách trên một khoản đang mở, kèm nút theo quyền; khoản không gắn được tài khoản thì không hiện gì. */
export function AccountLine({ d }: { d: RefundObligation }) {
  const { can } = usePerms();
  const [job, setJob] = useState<"edit" | "reveal" | null>(null);
  const customerId = d.customerId;
  if (d.status !== "open" || customerId === undefined) return null;
  const a = d.bankAccount;
  // Lưu: người sửa hồ sơ khách hoặc người ghi hoàn tiền. Xem số đầy đủ: chỉ người ghi hoàn tiền (người chuyển khoản).
  const save = can(PERM.customerUpdate) || can(PERM.refundRecord);
  const reveal = can(PERM.refundRecord);
  // Nhắn xin tài khoản: chỉ khi chưa có tài khoản, chỉ người đọc được Hộp chat. Mốc đã nhắn thì ai cũng thấy.
  const ask = a === undefined && can("conversation.read");
  const link = "h-auto gap-1 p-0 text-primary-strong max-md:min-h-9";
  const close = () => {
    setJob(null);
  };
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {a !== undefined ? (
        <>
          <span className="truncate tabular-nums">{accountLabel(a)}</span>
          <span className="truncate text-xs text-foreground-mid">
            {a.accountHolder} · lưu ngày {formatDate(a.savedAt)}
          </span>
        </>
      ) : d.accountAskedAt === undefined ? (
        <span className="text-foreground-mid">Chưa có tài khoản nhận hoàn</span>
      ) : (
        <span className="text-foreground-mid tabular-nums">Đã nhắn xin · {shortTime(d.accountAskedAt)}</span>
      )}
      {(save || ask || (reveal && a !== undefined)) && (
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {reveal && a !== undefined && (
            <Button
              variant="link"
              className={link}
              onClick={() => {
                setJob("reveal");
              }}
            >
              <Eye /> Xem số tài khoản
            </Button>
          )}
          {save && (
            <Button
              variant="link"
              className={link}
              onClick={() => {
                setJob("edit");
              }}
            >
              {a === undefined ? (
                <>
                  <Plus /> Thêm tài khoản
                </>
              ) : (
                <>
                  <Pencil /> Sửa
                </>
              )}
            </Button>
          )}
          {ask &&
            (d.chat === undefined ? (
              <span className="flex items-center gap-1 text-foreground-mid max-md:min-h-9 [&_svg]:size-4">
                <MessageCircleOff /> Chưa có cuộc chat
              </span>
            ) : (
              <Button asChild variant="link" className={link}>
                <Link to={`/inbox/${encodeURIComponent(d.chat.id)}`} state={{ loiNhanSan: askMessage(d) }}>
                  <MessageCircle /> {d.accountAskedAt === undefined ? "Nhắn xin tài khoản" : "Nhắn lại"}
                </Link>
              </Button>
            ))}
        </span>
      )}
      {job === "edit" && <AccountForm d={d} customerId={customerId} onClose={close} />}
      {job === "reveal" && <AccountReveal d={d} onClose={close} />}
    </div>
  );
}

function AccountForm({ d, customerId, onClose }: { d: RefundObligation; customerId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const old = d.bankAccount;
  // Máy chủ không trả số cũ: sửa là nhập lại số tài khoản.
  const [first] = useState<AccountDraft>(() => {
    const bank = old === undefined ? undefined : bankOf(old.bankBin);
    return {
      bankText: bank?.name ?? "",
      bankBin: bank?.bin ?? "",
      bankAccount: "",
      accountHolder: old?.accountHolder ?? "",
    };
  });
  const [draft, setDraft] = useState(first);
  const [tried, setTried] = useState(false);
  const leave = useLeaveGuard("Tài khoản nhận hoàn");
  leave.setDirty(
    draft.bankBin !== first.bankBin ||
      draft.bankAccount !== first.bankAccount ||
      draft.accountHolder !== first.accountHolder,
  );
  // Mỗi quyền một đường của máy chủ: người sửa hồ sơ khách đi đường của khách, người ghi hoàn tiền đi đường của hoàn tiền.
  const byCustomer = can(PERM.customerUpdate);
  // Đường của hoàn tiền đi theo khoản hoàn: máy chủ tự lấy khách của đơn.
  const write = useWriteAction((key, body: CustomerBankAccountInput) => {
    const headers = { "Idempotency-Key": key };
    return unwrap(
      byCustomer
        ? putCustomerBankAccount({ path: { id: customerId }, body, headers })
        : putRefundBankAccount({ path: { id: d.id }, body, headers }),
    );
  });
  const busy = write.pending;
  const errors = accountProblems(draft);
  const shown = tried ? errors : {};
  const set = (patch: Partial<AccountDraft>) => {
    setDraft((x) => ({ ...x, ...patch }));
  };
  const close = () => {
    leave.guard(onClose);
  };
  const save = () => {
    setTried(true);
    const body = accountInput(draft);
    if (body === null) return;
    void write.run(body).then((r) => {
      if (!r.ok) {
        failToast("Chưa lưu được tài khoản", r.error);
        return;
      }
      void qc.invalidateQueries({ queryKey: debtKey() });
      toast.success(`Đã lưu tài khoản nhận hoàn, đơn ${d.orderCode ?? ""}`);
      onClose();
    });
  };
  return (
    <>
      <Popup
        icon={Landmark}
        title={old === undefined ? "Thêm tài khoản nhận hoàn" : "Sửa tài khoản nhận hoàn"}
        text={`Đơn ${d.orderCode ?? ""} · lưu vào hồ sơ khách, lần hoàn sau dùng lại`}
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          {old !== undefined && (
            <p className="rounded-lg bg-muted px-3 py-2 text-foreground-mid">
              Đang lưu <span className="tabular-nums">{accountLabel(old)}</span>. Màn không giữ số cũ, nhập lại số tài
              khoản. Phiếu chi đã ghi vẫn giữ tài khoản cũ.
            </p>
          )}
          <BankField id="hoan-ngan-hang" value={draft} error={shown.bankBin} disabled={busy} onChange={set} />
          <TextField
            id="hoan-stk"
            label="Số tài khoản *"
            placeholder="Nhập số tài khoản"
            inputMode="numeric"
            spellCheck={false}
            className={`${INPUT} tabular-nums`}
            disabled={busy}
            error={shown.bankAccount}
            value={draft.bankAccount}
            onChange={(e) => {
              set({ bankAccount: digits(e.target.value) });
            }}
          />
          <TextField
            id="hoan-chu-tk"
            label="Tên chủ tài khoản *"
            placeholder="VD: NGUYEN THI HANH"
            help="Viết như trên thẻ. Tài khoản của người thân cũng được."
            maxLength={120}
            spellCheck={false}
            className={INPUT}
            disabled={busy}
            error={shown.accountHolder}
            value={draft.accountHolder}
            onChange={(e) => {
              set({ accountHolder: e.target.value.toUpperCase() });
            }}
          />
          {write.message !== null && <PopupError>{write.message}</PopupError>}
        </PopupBody>
        <PopupFooter confirm="Lưu tài khoản" icon={Landmark} busy={busy} onCancel={close} onConfirm={save} />
      </Popup>
      {leave.ask}
    </>
  );
}

function AccountReveal({ d, onClose }: { d: RefundObligation; onClose: () => void }) {
  return (
    <RevealPopup
      title="Xem số tài khoản của khách"
      confirm="Xem số tài khoản"
      head={
        <>
          <span className="tabular-nums">Đơn {d.orderCode}</span>
          {d.bankAccount !== undefined && (
            <span className="block text-xs font-normal text-foreground-mid tabular-nums">
              {accountLabel(d.bankAccount)}
            </span>
          )}
        </>
      }
      hint="Số tài khoản hiện trong 60 giây rồi tự đóng. Đóng hộp là mất, không lưu trên máy."
      load={(key, signal) =>
        unwrap(revealRefundBankAccount({ path: { id: d.id }, headers: { "Idempotency-Key": key }, signal }))
      }
      rows={(x) => [
        { label: "Ngân hàng", value: bankOf(x.bankBin)?.name ?? x.bankName },
        { label: "Số tài khoản", value: x.bankAccount, big: true },
        { label: "Chủ tài khoản", value: x.accountHolder },
      ]}
      copy={(x) => ({ label: "Sao chép số tài khoản", value: x.bankAccount, done: "Đã sao chép số tài khoản" })}
      onClose={onClose}
    />
  );
}
