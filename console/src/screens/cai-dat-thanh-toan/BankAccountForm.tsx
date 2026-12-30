// Popup thêm, sửa tài khoản nhận tiền. Hai khóa chỉ ghi: gõ ở ô mật khẩu, lấy ra là xóa khỏi ô ngay khi gửi, không đọc
// lại được; không đưa vào cache, bộ nhớ trình duyệt hay log.
import { useState } from "react";
import { KeyRound, Landmark } from "lucide-react";
import { toast } from "sonner";
import {
  createPaymentAccount,
  putPaymentAccountCredentials,
  updatePaymentAccount,
  type CreatePaymentAccountRequest,
  type PaymentAccount,
  type PutPaymentAccountCredentialsRequest,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  INPUT,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  failToast,
  isConflict,
} from "../../shared/khung";
import { BANKS, bankOf } from "../../shared/nganHang";
import { payError, validateAccount } from "./payRules";

const PROVIDERS = [{ id: "sepay", name: "SePay" }];
const BANK_OPTIONS = BANKS.map((b) => ({ id: b.bin, name: b.name }));
const KEYS = [
  { key: "apiKey", id: "tt-api-key", label: "Khóa API", placeholder: "Dán khóa API lấy ở SePay" },
  { key: "webhookKey", id: "tt-webhook-key", label: "Khóa webhook", placeholder: "Dán khóa webhook đặt ở SePay" },
] as const;
type KeyName = (typeof KEYS)[number]["key"];
const NO_KEYS: Record<KeyName, string> = { apiKey: "", webhookKey: "" };

/** `at`: tài khoản đang sửa; null là tạo mới. */
function saveAccount(
  key: string,
  { at, fields }: { at: { id: string; version: number } | null; fields: CreatePaymentAccountRequest },
) {
  const headers = { "Idempotency-Key": key };
  return at === null
    ? unwrap(createPaymentAccount({ body: fields, headers }))
    : unwrap(updatePaymentAccount({ path: { id: at.id }, body: { ...fields, version: at.version }, headers }));
}

/** Khóa chỉ gửi đi, máy chủ không bao giờ trả lại. Ô không đổi thì không gửi. */
const saveKeys = (key: string, { id, ...body }: PutPaymentAccountCredentialsRequest & { id: string }) =>
  unwrap(putPaymentAccountCredentials({ path: { id }, body, headers: { "Idempotency-Key": key } }));

/** Hai ô khóa. Người gọi lấy bằng take() rồi clear() ngay khi gửi; ô để trống là giữ khóa cũ. */
function useKeys(has: Record<KeyName, boolean>, busy: boolean) {
  const [values, setValues] = useState(NO_KEYS);
  const [open, setOpen] = useState<Record<KeyName, boolean>>({ apiKey: false, webhookKey: false });
  return {
    take: (): { apiKey?: string; webhookKey?: string } => ({
      ...(values.apiKey.trim() === "" ? {} : { apiKey: values.apiKey.trim() }),
      ...(values.webhookKey.trim() === "" ? {} : { webhookKey: values.webhookKey.trim() }),
    }),
    clear: () => {
      setValues(NO_KEYS);
    },
    dirty: values.apiKey !== "" || values.webhookKey !== "",
    fields: KEYS.map((k) =>
      has[k.key] && !open[k.key] ? (
        <Field key={k.key} className="gap-1.5">
          <FieldLabel>{k.label}</FieldLabel>
          <div className="flex items-center gap-3">
            <span className="text-foreground-mid">Đã có khóa</span>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Đổi ${k.label.toLowerCase()}`}
              onClick={() => {
                setOpen((o) => ({ ...o, [k.key]: true }));
              }}
            >
              <KeyRound /> Đổi khóa
            </Button>
          </div>
        </Field>
      ) : (
        <TextField
          key={k.key}
          id={k.id}
          label={k.label}
          type="password"
          className={INPUT}
          autoComplete="new-password"
          placeholder={k.placeholder}
          maxLength={4096}
          disabled={busy}
          value={values[k.key]}
          onChange={(e) => {
            setValues((v) => ({ ...v, [k.key]: e.target.value }));
          }}
        />
      ),
    ),
  };
}

export function BankAccountForm({
  account,
  onClose,
  onDone,
}: {
  /** Không có là thêm mới. Bản mới nhất của danh sách, để lần bấm lại dùng version mới. */
  account: PaymentAccount | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const [first] = useState(() => ({
    bankBin: account?.bankBin ?? "",
    accountNumber: account?.accountNumber ?? "",
    accountName: account?.accountName ?? "",
  }));
  const [draft, setDraft] = useState(first);
  const [tried, setTried] = useState(false);
  const save = useWriteAction(saveAccount);
  const putKeys = useWriteAction(saveKeys);
  const busy = save.pending || putKeys.pending;
  const keys = useKeys({ apiKey: account?.hasApiKey === true, webhookKey: account?.hasWebhookKey === true }, busy);
  const errors = validateAccount(draft);
  const shown = tried ? errors : {};
  const changed = JSON.stringify(draft) !== JSON.stringify(first);
  const failed: unknown = save.error ?? putKeys.error;
  const why = payError(failed);
  const set = (patch: Partial<typeof draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  const submit = async () => {
    if (busy) return;
    setTried(true);
    const bank = bankOf(draft.bankBin);
    if (bank === undefined || Object.keys(errors).length > 0) return;
    const typed = keys.take();
    keys.clear();
    let target = account;
    if (account === undefined || changed) {
      const r = await save.run({
        at: account === undefined ? null : { id: account.id, version: account.version },
        fields: {
          provider: "sepay",
          bankBin: bank.bin,
          bankName: bank.name,
          accountNumber: draft.accountNumber,
          accountName: draft.accountName.trim(),
          status: account?.status ?? "active",
        },
      });
      if (!r.ok) {
        if (isConflict(r.error)) onDone();
        return;
      }
      target = r.data;
    }
    if (target !== undefined && Object.keys(typed).length > 0) {
      const r = await putKeys.run({ ...typed, id: target.id, version: target.version });
      if (!r.ok) {
        // Tài khoản vừa tạo mà khóa chưa lưu: đóng hộp để khỏi tạo lần hai, dòng tài khoản còn nút Sửa.
        if (account === undefined) {
          failToast("Đã lưu tài khoản, chưa lưu được khóa", r.error);
          onClose();
        }
        onDone();
        return;
      }
    }
    toast.success("Đã lưu tài khoản nhận tiền");
    onDone();
    onClose();
  };

  return (
    <Popup
      icon={Landmark}
      title={account === undefined ? "Thêm tài khoản nhận tiền" : "Sửa tài khoản nhận tiền"}
      text="Khóa lưu xong không xem lại được"
      size="md"
      busy={busy}
      dirty={changed || keys.dirty}
      onClose={onClose}
    >
      <PopupBody className="gap-3" onEnter={() => void submit()}>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <PickField
            label="Nhà cung cấp"
            empty="Chọn nhà cung cấp"
            value="sepay"
            options={PROVIDERS}
            disabled={busy}
            onChange={() => undefined}
          />
          <div className="flex flex-col gap-1.5">
            <PickField
              label="Ngân hàng"
              empty="Chọn ngân hàng"
              value={draft.bankBin}
              options={BANK_OPTIONS}
              disabled={busy}
              onChange={(bankBin) => {
                set({ bankBin });
              }}
            />
            {shown.bankBin !== undefined && <p className="text-sm text-destructive">{shown.bankBin}</p>}
          </div>
          <TextField
            id="tt-account-number"
            label="Số tài khoản"
            inputMode="numeric"
            placeholder="VD: 0123456789"
            maxLength={19}
            className={`${INPUT} tabular-nums`}
            disabled={busy}
            error={shown.accountNumber}
            value={draft.accountNumber}
            onChange={(e) => {
              set({ accountNumber: e.target.value.replace(/\s/gu, "") });
            }}
          />
          <TextField
            id="tt-account-name"
            label="Chủ tài khoản"
            placeholder="VD: HKD ELIMAZ"
            maxLength={120}
            disabled={busy}
            error={shown.accountName}
            value={draft.accountName}
            onChange={(e) => {
              set({ accountName: e.target.value });
            }}
          />
          {keys.fields}
        </div>
        {failed !== null && <PopupError>{typeof why === "string" ? why : errorMessage(why)}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu tài khoản" busy={busy} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}
