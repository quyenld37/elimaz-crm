// Ô Tiêu điểm của form đơn (docs/plan/tich-diem.md, việc 5), nằm ngay dưới ô Mã giảm giá.
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { INPUT, formatCount, formatMoney } from "../../shared/khung";
import type { CustomerPoints, LoyaltySettings } from "../../shared/loyalty";
import type { Redeem } from "./redeemRules";

export function RedeemField({
  member,
  had,
  settings,
  text,
  redeem,
  lowered,
  locked,
  onText,
}: {
  member: CustomerPoints;
  /** Điểm đơn này đã tiêu từ lần lưu trước. */
  had: number;
  settings: LoyaltySettings;
  text: string;
  redeem: Redeem;
  /** Vừa tự hạ về mức này vì đổi món hay đổi mã; null: không. */
  lowered: number | null;
  /** Câu giải thích khi không sửa được; null: sửa được. */
  locked: string | null;
  onText: (v: string) => void;
}) {
  const own = member.points + had;
  const level = member.level === null ? "" : ` · ${member.level.name}`;
  if (own < settings.minRedeem) {
    return (
      <p className="text-small text-muted-foreground">
        Khách có {formatCount(own)} điểm, cần {formatCount(settings.minRedeem)} điểm mới tiêu được
      </p>
    );
  }
  return (
    <Field className="gap-1.5" data-invalid={redeem.error !== null}>
      <FieldLabel htmlFor="don-diem">Tiêu điểm</FieldLabel>
      <FieldDescription>
        Khách có {formatCount(own)} điểm ({formatMoney(own * settings.redeemValue)}){level}
      </FieldDescription>
      <InputGroup className={INPUT}>
        <InputGroupInput
          id="don-diem"
          inputMode="numeric"
          placeholder="Số điểm"
          maxLength={8}
          className="tabular-nums"
          aria-invalid={redeem.error !== null}
          disabled={locked !== null}
          value={text}
          onChange={(e) => {
            onText(e.target.value);
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            disabled={locked !== null || redeem.max === 0}
            onClick={() => {
              onText(String(redeem.max));
            }}
          >
            Dùng tối đa
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {redeem.error !== null ? (
        <FieldError>{redeem.error}</FieldError>
      ) : locked !== null ? (
        <FieldDescription>{locked}</FieldDescription>
      ) : lowered !== null ? (
        <FieldDescription>
          Đã giảm còn {formatCount(lowered)} điểm{redeem.discount > 0 && `, giảm ${formatMoney(redeem.discount)}`}
        </FieldDescription>
      ) : redeem.points > 0 ? (
        <FieldDescription>Giảm {formatMoney(redeem.discount)}</FieldDescription>
      ) : redeem.max === 0 ? (
        <FieldDescription>Đơn này chưa đủ tiền hàng để tiêu điểm</FieldDescription>
      ) : null}
    </Field>
  );
}
