// Hộp thêm, sửa tài khoản ngân hàng nhận tiền hoàn của khách, dùng chung cho Cần hoàn khách và hồ sơ khách.
import { useState } from "react";
import { Landmark } from "lucide-react";
import type { CustomerBankAccount, CustomerBankAccountInput } from "../api";
import { useWriteAction } from "../app/idempotency";
import { accountInput, accountLabel, accountProblems, digits, type AccountDraft } from "./customerBank";
import {
  BankField,
  INPUT,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  failToast,
  useLeaveGuard,
} from "./khung";
import { bankOf } from "./nganHang";

/** Hộp thêm, sửa tài khoản nhận hoàn. Nơi mở chọn đường ghi (send) và tự đọc lại dữ liệu của mình (onSaved). */
export function CustomerBankForm({
  old,
  about,
  send,
  onSaved,
  onClose,
}: {
  old: CustomerBankAccount | undefined;
  /** Tài khoản này của ai: "Đơn DH1", tên khách. */
  about: string;
  send: (key: string, body: CustomerBankAccountInput) => Promise<CustomerBankAccount>;
  onSaved: () => void;
  onClose: () => void;
}) {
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
  const write = useWriteAction(send);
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
      onSaved();
      onClose();
    });
  };
  return (
    <>
      <Popup
        icon={Landmark}
        title={old === undefined ? "Thêm tài khoản nhận hoàn" : "Sửa tài khoản nhận hoàn"}
        text={`${about} · lưu vào hồ sơ khách, lần hoàn sau dùng lại`}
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
