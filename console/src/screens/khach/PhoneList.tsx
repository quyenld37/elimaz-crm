// Các SĐT của khách đang sửa: thêm, bỏ đều lưu ngay. Khách luôn còn ít nhất một số.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Customer } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { INPUT, Popup, PopupFooter, displayPhone } from "../../shared/khung";

export function PhoneList({
  customer,
  text,
  error,
  disabled,
  onText,
  onAdd,
  onRemove,
}: {
  customer: Customer;
  /** Số đang gõ để thêm. */
  text: string;
  error: string | undefined;
  disabled: boolean;
  onText: (v: string) => void;
  onAdd: () => void;
  onRemove: (identityId: string) => void;
}) {
  const [ask, setAsk] = useState<{ id: string; value: string } | null>(null);
  const phones = customer.identities.filter((i) => i.kind === "phone");
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor="kh-them-sdt">Số điện thoại *</FieldLabel>
      {phones.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {phones.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-1 pr-1 pl-3">
              <span className="min-w-0 flex-1 font-semibold tabular-nums">{displayPhone(p.value)}</span>
              {phones.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground max-md:size-9"
                  aria-label={`Bỏ số ${displayPhone(p.value)}`}
                  disabled={disabled}
                  onClick={() => {
                    setAsk(p);
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id="kh-them-sdt"
          inputMode="tel"
          autoComplete="off"
          maxLength={20}
          placeholder="VD: 0912 345 678"
          className={INPUT}
          disabled={disabled}
          aria-invalid={error !== undefined}
          value={text}
          onChange={(e) => {
            onText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") onAdd();
          }}
        />
        <Button variant="secondary" className={INPUT} disabled={disabled || text.trim() === ""} onClick={onAdd}>
          <Plus /> Thêm SĐT
        </Button>
      </div>
      {error !== undefined && <FieldError>{error}</FieldError>}
      {ask !== null && (
        <Popup
          icon={Trash2}
          tone="danger"
          title="Bỏ số điện thoại"
          text={`${customer.fullName} · ${displayPhone(ask.value)}`}
          onClose={() => {
            setAsk(null);
          }}
        >
          <PopupFooter
            confirm="Bỏ số"
            danger
            onCancel={() => {
              setAsk(null);
            }}
            onConfirm={() => {
              setAsk(null);
              onRemove(ask.id);
            }}
          />
        </Popup>
      )}
    </Field>
  );
}
