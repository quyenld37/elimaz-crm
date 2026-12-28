// Ô gửi hãng dùng chung cho form đơn (tab Xác nhận) và tab Gửi vận chuyển, cùng tên với Nhanh: phí ship báo khách, lấy theo
// phí HVC, tùy chọn giao, khối lượng, kích thước.
import { useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { badWeight, type ParcelDraft } from "./parcelDraft";
import { INPUT, MoneyInput, moneyInput, parseMoney } from "../../shared/khung";
import { REFUSE_FEE, REFUSE_FEE_TEXT, badRefuseFee, useRefuseFee } from "../../shared/refuseFee";

/** Một tùy chọn bật tắt gọn trong một viên; `locked`: có như Nhanh nhưng chưa dùng được. */
function Option({
  id,
  label,
  checked = false,
  disabled = false,
  locked = false,
  plain = false,
  onChange,
  children,
}: {
  id: string;
  label: string;
  checked?: boolean;
  disabled?: boolean;
  locked?: boolean;
  /** Không viền, mỗi tùy chọn một dòng. */
  plain?: boolean;
  onChange?: (on: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5",
        plain ? "min-h-9 w-full max-md:min-h-11" : "min-h-11 rounded-lg border px-3 max-sm:w-full",
        checked && !plain && "border-primary/40 bg-primary-soft",
      )}
    >
      <Switch id={id} checked={checked} disabled={disabled || locked} onCheckedChange={onChange} />
      <Label htmlFor={id} className={cn("py-2 leading-snug", locked && "text-muted-foreground")}>
        {label} {locked && <Lock aria-label="Đang khóa" className="size-3.5" />}
      </Label>
      {children}
    </div>
  );
}

/** Đúng các ô của Nhanh: khai giá, khối lượng, kích thước, giao một phần, phí khi khách từ chối, dễ vỡ, gộp kiện. */
export function ParcelFields({
  value,
  onChange,
  disabled = false,
  declare,
  compact = false,
  children,
}: {
  value: ParcelDraft;
  onChange: (d: ParcelDraft) => void;
  disabled?: boolean;
  /** Tab Xác nhận của Nhanh có thêm Khai giá; số là tiền hàng, khai khi để trống ô. */
  declare?: number;
  /** Bản gọn của Hộp chat: luôn hai cột, mục còn khóa nơi gọi tự hiện. */
  compact?: boolean;
  /** Ô đứng đầu hàng (phí ship báo khách). */
  children?: ReactNode;
}) {
  // Bật mà xóa trắng ô thì công tắc vẫn bật để gõ số khác.
  const [typing, setTyping] = useState(false);
  const refuse = typing || value.feeOnRefuse !== "";
  const badRefuse = badRefuseFee(value.feeOnRefuse);
  const { fee = 0 } = useRefuseFee();
  const badDeclared = value.declared.trim() !== "" && parseMoney(value.declared) === null;
  const size = (k: "length" | "width" | "height", label: string, hint: string) => (
    <InputGroupInput
      id={`gui-${k}`}
      aria-label={label}
      inputMode="numeric"
      className="min-w-0 px-1 text-center tabular-nums"
      placeholder={hint}
      disabled={disabled}
      value={value[k]}
      onChange={(e) => {
        onChange({ ...value, [k]: e.target.value });
      }}
    />
  );
  return (
    <div className="@container flex flex-col gap-4">
      <div
        className={cn(
          "grid items-start gap-x-4 gap-y-3 @md:grid-cols-2",
          compact && "grid-cols-2 gap-x-2.5",
          !compact && declare !== undefined && "@3xl:grid-cols-4",
        )}
      >
        {children}
        {declare !== undefined && (
          <Field className="gap-1.5" data-invalid={badDeclared}>
            <FieldLabel htmlFor="gui-khai-gia">Giá trị khai giá</FieldLabel>
            <MoneyInput
              id="gui-khai-gia"
              label="Giá trị khai giá"
              placeholder={declare === 0 ? "VD: 500.000" : moneyInput(declare)}
              disabled={disabled}
              invalid={badDeclared}
              value={value.declared}
              onChange={(declared) => {
                onChange({ ...value, declared });
              }}
            />
            {badDeclared ? (
              <FieldError data-bad="true">Khai giá phải là số tiền, ví dụ 500.000.</FieldError>
            ) : (
              <p className="text-xs text-foreground-mid">Để trống: khai theo tiền hàng</p>
            )}
          </Field>
        )}
        <Field className="gap-1.5" data-invalid={badWeight(value)}>
          <FieldLabel htmlFor="gui-weight">Khối lượng</FieldLabel>
          <InputGroup className={INPUT}>
            <InputGroupInput
              id="gui-weight"
              inputMode="numeric"
              className="tabular-nums"
              placeholder="VD: 300"
              aria-invalid={badWeight(value)}
              disabled={disabled}
              value={value.weight}
              onChange={(e) => {
                onChange({ ...value, weight: e.target.value });
              }}
            />
            <InputGroupAddon align="inline-end">gram</InputGroupAddon>
          </InputGroup>
          {badWeight(value) && <FieldError data-bad="true">Khối lượng từ 1 đến 1.000.000 gram.</FieldError>}
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="gui-length">Dài x Rộng x Cao</FieldLabel>
          <InputGroup className={INPUT}>
            {size("length", "Chiều dài", "30")}
            <InputGroupText aria-hidden>x</InputGroupText>
            {size("width", "Chiều rộng", "20")}
            <InputGroupText aria-hidden>x</InputGroupText>
            {size("height", "Chiều cao", "10")}
            <InputGroupAddon align="inline-end">cm</InputGroupAddon>
          </InputGroup>
        </Field>
      </div>
      <div className={cn("flex flex-wrap", compact ? "gap-x-2" : "gap-2")}>
        <Option
          id="gui-mot-phan"
          plain={compact}
          label="Giao hàng một phần"
          checked={value.partial}
          disabled={disabled}
          onChange={(partial) => {
            onChange({ ...value, partial });
          }}
        />
        <Option
          id="gui-tu-choi"
          plain={compact}
          label="Thu phí khi khách từ chối nhận hàng"
          checked={refuse}
          disabled={disabled}
          onChange={(on) => {
            setTyping(on);
            onChange({ ...value, feeOnRefuse: on ? moneyInput(fee === 0 ? REFUSE_FEE : fee) : "" });
          }}
        >
          {refuse && (
            <div className={cn("ml-auto w-28 shrink-0 rounded-lg bg-background", !compact && "-mr-1.5")}>
              <MoneyInput
                label="Giá trị phí cần thu"
                placeholder="VD: 30.000"
                className="h-8 max-md:h-9"
                disabled={disabled}
                invalid={badRefuse}
                value={value.feeOnRefuse}
                onChange={(feeOnRefuse) => {
                  setTyping(true);
                  onChange({ ...value, feeOnRefuse });
                }}
              />
            </div>
          )}
        </Option>
        {!compact && (
          <>
            <Option id="gui-de-vo" label="Hàng dễ vỡ" locked />
            <Option id="gui-gop-kien" label="Gộp kiện" locked />
          </>
        )}
      </div>
      {badRefuse && <FieldError data-bad="true">{REFUSE_FEE_TEXT}</FieldError>}
    </div>
  );
}

/** Phí ship báo khách + ô tích "Lấy theo phí HVC". Tích thì ô phí khóa, đi theo phí hãng báo. */
export function ShipFeeField({
  id,
  inline = false,
  value,
  error,
  disabled,
  follow,
  followHint,
  noFollow = false,
  onChange,
  onDone,
  onFollow,
  hint,
}: {
  id: string;
  /** Nhãn và ô cùng một dòng, để đứng trong bảng tính tiền. */
  inline?: boolean;
  value: string;
  error: string | null;
  disabled: boolean;
  follow: boolean;
  /** Vì sao chưa tích được; null: tích được. */
  followHint: string | null;
  /** Thiếu quyền xem bảng giá: không có ô "Lấy theo phí HVC". */
  noFollow?: boolean;
  onChange: (v: string) => void;
  onDone?: () => void;
  onFollow: (on: boolean) => void;
  /** Phí đang lấy theo đâu, hay vì sao chưa tính được. */
  hint?: string | null;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== null}>
      <div className={inline ? "flex items-center justify-between gap-3" : "contents"}>
        <FieldLabel htmlFor={id} className={cn(inline && "font-normal text-foreground-mid")}>
          Phí ship báo khách
        </FieldLabel>
        <MoneyInput
          id={id}
          label="Phí ship báo khách"
          placeholder="Nhập phí ship"
          className={cn(INPUT, inline && "w-36 shrink-0")}
          disabled={disabled || follow}
          invalid={error !== null}
          value={value}
          onChange={onChange}
          onDone={onDone}
        />
      </div>
      {error !== null && <FieldError>{error}</FieldError>}
      {hint != null && (
        <p role="status" className="text-xs break-words text-foreground-mid">
          {hint}
        </p>
      )}
      {!noFollow && (
        <>
          <Label className="w-fit py-1 font-normal max-md:min-h-11">
            <Checkbox
              checked={follow}
              disabled={disabled || followHint !== null}
              onCheckedChange={(v) => {
                onFollow(v === true);
              }}
            />
            Lấy theo phí HVC
          </Label>
          {followHint !== null && <p className="text-xs text-foreground-mid">{followHint}</p>}
        </>
      )}
    </Field>
  );
}
