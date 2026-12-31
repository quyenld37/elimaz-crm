// Ô chọn ngân hàng nhận tiền: gõ tên hoặc mã, chọn trong danh sách VietQR. Chỉ tính là đã chọn khi có mã BIN.
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { BANKS, searchBanks } from "../nganHang";
import { INPUT } from "./MoneyInput";
import { Suggest } from "./Suggest";

export function BankField({
  id,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  /** bankText: chữ đang gõ trong ô; bankBin: mã BIN của ngân hàng đã chọn, rỗng khi đang gõ dở. */
  value: { bankText: string; bankBin: string };
  error: string | undefined;
  disabled: boolean;
  onChange: (next: { bankText: string; bankBin: string }) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>Ngân hàng *</FieldLabel>
      <Suggest
        id={id}
        look="select"
        className={INPUT}
        placeholder="Gõ tên hoặc mã, VD: VCB"
        aria-invalid={error !== undefined}
        disabled={disabled}
        value={value.bankText}
        onValue={(next) => {
          onChange({ bankText: next, bankBin: "" });
        }}
        items={value.bankBin === "" ? searchBanks(value.bankText) : BANKS}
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
          onChange({ bankText: b.name, bankBin: b.bin });
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
