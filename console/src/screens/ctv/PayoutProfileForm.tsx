// Popup nhập, sửa thông tin nhận tiền (plan docs/plan/ctv.md việc 3). Máy chủ không trả số cũ nên sửa là nhập lại đủ các
// số. Số chỉ nằm trong state của popup: đóng là mất, câu báo lỗi không lặp lại số.
import { useState, type ComponentProps } from "react";
import { TriangleAlert, WalletCards } from "lucide-react";
import { putAffiliatePayoutProfile, type AffiliateDetail, type PayoutProfileInput } from "../../api";
import { unwrap } from "../../app/errors";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  INPUT,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Suggest,
  useLeaveGuard,
} from "../../shared/khung";
import { useAct } from "./AffiliateActions";
import { BANKS, bankOf, searchBanks } from "./banks";

interface Draft {
  idNumber: string;
  taxCode: string;
  /** Chữ trong ô Ngân hàng; chỉ tính là đã chọn khi có bankBin. */
  bankText: string;
  bankBin: string;
  bankAccount: string;
  accountHolder: string;
  taxCommitment: boolean;
}

/** Dán "0123 456 789" hay có chấm, gạch vẫn nhận. */
const digits = (s: string) => s.replace(/[\s.-]/gu, "");
const spaced = (s: string) => s.trim().replace(/\s+/gu, " ");

/** Cùng luật với máy chủ (PutProfile của module affiliate). */
function validate(d: Draft): Partial<Record<keyof Draft, string>> {
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (!/^\d{12}$/u.test(d.idNumber)) errors.idNumber = "Số CCCD phải đủ 12 số";
  if (!/^(\d{10}|\d{13})?$/u.test(d.taxCode)) errors.taxCode = "Mã số thuế có 10 hoặc 13 số, không có thì để trống";
  if (bankOf(d.bankBin) === undefined) errors.bankBin = "Chọn một ngân hàng trong danh sách";
  if (!/^\d{6,20}$/u.test(d.bankAccount)) errors.bankAccount = "Số tài khoản từ 6 đến 20 số, không có chữ";
  const holder = spaced(d.accountHolder);
  if (holder === "") errors.accountHolder = "Nhập tên chủ tài khoản";
  else if (new TextEncoder().encode(holder).length > 120)
    errors.accountHolder = "Tên dài quá, viết không dấu như trên thẻ";
  return errors;
}

function Text({
  id,
  label,
  help,
  error,
  ...input
}: { id: string; label: string; help?: string; error?: string | undefined } & ComponentProps<typeof Input>) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        className={`${INPUT} tabular-nums`}
        aria-invalid={error !== undefined}
        {...input}
      />
      {help !== undefined && <FieldDescription>{help}</FieldDescription>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

export function PayoutProfileForm({ detail, onClose }: { detail: AffiliateDetail; onClose: () => void }) {
  const { affiliate: a, profile: p } = detail;
  // Chỉ điền sẵn thứ hồ sơ vẫn hiện; ba số luôn trống.
  const [first] = useState<Draft>(() => {
    const bank = bankOf(p.bankBin);
    return {
      idNumber: "",
      taxCode: "",
      bankText: bank?.name ?? "",
      bankBin: bank?.bin ?? "",
      bankAccount: "",
      accountHolder: p.accountHolder,
      taxCommitment: p.taxCommitment,
    };
  });
  const [draft, setDraft] = useState(first);
  const [tried, setTried] = useState(false);
  const leave = useLeaveGuard("Thông tin nhận tiền");
  leave.setDirty(Object.entries(draft).some(([k, v]) => v !== Object.entries(first).find(([x]) => x === k)?.[1]));
  const act = useAct(
    (key, body: PayoutProfileInput & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(putAffiliatePayoutProfile({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã lưu thông tin nhận tiền, đang chờ duyệt",
    "Chưa lưu được thông tin nhận tiền",
    onClose,
  );
  const busy = act.busy;
  const errors = validate(draft);
  const shown = tried ? errors : {};
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };
  const close = () => {
    leave.guard(onClose);
  };
  const save = () => {
    setTried(true);
    const bank = bankOf(draft.bankBin);
    if (bank === undefined || Object.keys(errors).length > 0) return;
    void act.run({
      id: a.id,
      idNumber: draft.idNumber,
      ...(draft.taxCode === "" ? {} : { taxCode: draft.taxCode }),
      bankBin: bank.bin,
      bankName: bank.name,
      bankAccount: draft.bankAccount,
      accountHolder: spaced(draft.accountHolder),
      taxCommitment: draft.taxCommitment,
    });
  };

  return (
    <>
      <Popup
        icon={WalletCards}
        title={p.exists ? "Sửa thông tin nhận tiền" : "Nhập thông tin nhận tiền"}
        text={`${a.fullName} · lưu xong ở trạng thái Chờ duyệt`}
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          {p.exists && (
            <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
              <TriangleAlert />
              <AlertDescription className="text-st-amber-fg">
                Màn không giữ số cũ, nhập lại đủ các số.
                {p.verified && " Lưu xong phải duyệt lại, kỳ chi sau mới dùng thông tin mới."}
              </AlertDescription>
            </Alert>
          )}
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <Text
              id="ctv-cccd"
              label="Số CCCD *"
              placeholder="Nhập đủ 12 số"
              inputMode="numeric"
              disabled={busy}
              error={shown.idNumber}
              value={draft.idNumber}
              onChange={(e) => {
                set({ idNumber: digits(e.target.value) });
              }}
            />
            <Text
              id="ctv-mst"
              label="Mã số thuế cá nhân"
              placeholder="10 hoặc 13 số"
              help="Để trống thì dùng số CCCD."
              inputMode="numeric"
              disabled={busy}
              error={shown.taxCode}
              value={draft.taxCode}
              onChange={(e) => {
                set({ taxCode: digits(e.target.value) });
              }}
            />
          </div>
          <Field className="gap-1.5" data-invalid={shown.bankBin !== undefined}>
            <FieldLabel htmlFor="ctv-ngan-hang">Ngân hàng *</FieldLabel>
            <Suggest
              id="ctv-ngan-hang"
              look="select"
              className={INPUT}
              placeholder="Gõ tên hoặc mã, VD: VCB"
              aria-invalid={shown.bankBin !== undefined}
              disabled={busy}
              value={draft.bankText}
              onValue={(bankText) => {
                set({ bankText, bankBin: "" });
              }}
              items={draft.bankBin === "" ? searchBanks(draft.bankText) : BANKS}
              loading={false}
              empty="Không có ngân hàng này"
              itemKey={(b) => b.bin}
              render={(b) => (
                <span className="min-w-0">
                  <span className="block font-semibold">{b.name}</span>
                  <span className="block text-xs text-foreground-mid">{b.full}</span>
                </span>
              )}
              onPick={(b) => {
                set({ bankText: b.name, bankBin: b.bin });
              }}
            />
            {shown.bankBin !== undefined && <FieldError>{shown.bankBin}</FieldError>}
          </Field>
          <Text
            id="ctv-stk"
            label="Số tài khoản *"
            placeholder="Nhập số tài khoản"
            inputMode="numeric"
            disabled={busy}
            error={shown.bankAccount}
            value={draft.bankAccount}
            onChange={(e) => {
              set({ bankAccount: digits(e.target.value) });
            }}
          />
          <Text
            id="ctv-chu-tk"
            label="Tên chủ tài khoản *"
            placeholder="VD: NGUYEN THI HANH"
            help="Khác họ tên CTV thì lúc duyệt phải ghi lý do."
            maxLength={120}
            disabled={busy}
            error={shown.accountHolder}
            value={draft.accountHolder}
            onChange={(e) => {
              set({ accountHolder: e.target.value });
            }}
          />
          <Label className="min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal">
            <Checkbox
              checked={draft.taxCommitment}
              disabled={busy}
              onCheckedChange={(v) => {
                set({ taxCommitment: v === true });
              }}
            />
            Có cam kết thuế mẫu 08/CK-TNCN
          </Label>
          <div className="flex flex-col gap-1.5">
            <LockedItems items={["Tải ảnh giấy tờ", "Tự tra tên chủ tài khoản"]} />
            <p className="text-xs text-foreground-mid">Shop không lưu ảnh giấy tờ. Tra tên với ngân hàng sẽ làm sau.</p>
          </div>
          {act.message !== null && <PopupError>{act.message}</PopupError>}
        </PopupBody>
        <PopupFooter confirm="Lưu" icon={WalletCards} busy={busy} onCancel={close} onConfirm={save} />
      </Popup>
      {leave.ask}
    </>
  );
}
