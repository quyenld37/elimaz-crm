// Địa chỉ của khách đang sửa: thêm, sửa, xóa, đặt mặc định đều lưu ngay. Địa chỉ nào là mặc định do máy chủ trả về.
// Sửa ở đây không đổi địa chỉ của đơn đã tạo.
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Customer, CustomerAddress } from "../../api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { AreaField } from "../../shared/AreaField";
import { INPUT, Popup, PopupBody, PopupFooter, StatusBadge, displayPhone } from "../../shared/khung";
import { isMasked } from "../../shared/phone";
import type { AddressDraft, validateAddress } from "./customerFormRules";

export interface AddressEditor {
  /** Không có: địa chỉ mới. */
  id?: string;
  /** SĐT đang lưu của địa chỉ đang sửa (có thể đang bị che). */
  oldPhone?: string;
  version: number;
  draft: AddressDraft;
  /** Bản đang có ở máy chủ lúc mở, để biết đã gõ gì và ghép khi người khác vừa sửa. */
  base: AddressDraft;
  isDefault: boolean;
  tried: boolean;
}

export const addressLine = ({ address: a }: CustomerAddress) =>
  [a.line, a.wardName, a.provinceName].filter((x) => x !== undefined && x !== "").join(", ");

export function AddressList({
  customer,
  editor,
  errors,
  disabled,
  saving,
  onNew,
  onEdit,
  onChange,
  onSave,
  onDefault,
  onDelete,
}: {
  customer: Customer;
  editor: AddressEditor | null;
  errors: ReturnType<typeof validateAddress>;
  disabled: boolean;
  saving: boolean;
  onNew: () => void;
  onEdit: (a: CustomerAddress) => void;
  onChange: (next: AddressEditor | null) => void;
  onSave: () => void;
  onDefault: (a: CustomerAddress) => void;
  onDelete: (a: CustomerAddress) => void;
}) {
  const [ask, setAsk] = useState<CustomerAddress | null>(null);
  const addresses = [...customer.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const form = editor !== null && (
    <AddressFields editor={editor} errors={errors} disabled={disabled} onChange={onChange}>
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          className="max-md:h-11"
          disabled={disabled}
          onClick={() => {
            onChange(null);
          }}
        >
          Hủy địa chỉ
        </Button>
        <Button variant="secondary" className="max-md:h-11" disabled={disabled} onClick={onSave}>
          {saving && <Spinner />}
          Lưu địa chỉ
        </Button>
      </div>
    </AddressFields>
  );
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Địa chỉ">
      <span className="text-small font-semibold text-foreground-mid">Địa chỉ</span>
      {addresses.length === 0 && editor === null && <p className="text-muted-foreground">Chưa có địa chỉ.</p>}
      {addresses.map((a) =>
        editor?.id === a.id ? (
          <div key={a.id}>{form}</div>
        ) : (
          <div key={a.id} className="flex flex-col gap-1 rounded-lg border py-2 pr-2 pl-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 break-words">
                <div>{addressLine(a)}</div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {[a.address.name, displayPhone(a.address.phone)].filter((x) => x !== "").join(" · ")}
                </div>
              </div>
              {a.isDefault && (
                <StatusBadge hue="gray" className="shrink-0">
                  Mặc định
                </StatusBadge>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-1">
              {!a.isDefault && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-md:h-9"
                  disabled={disabled || editor !== null}
                  onClick={() => {
                    onDefault(a);
                  }}
                >
                  Đặt mặc định
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="max-md:h-9"
                disabled={disabled || editor !== null}
                onClick={() => {
                  onEdit(a);
                }}
              >
                <Pencil /> Sửa
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive max-md:h-9"
                disabled={disabled || editor !== null}
                onClick={() => {
                  setAsk(a);
                }}
              >
                <Trash2 /> Xóa
              </Button>
            </div>
          </div>
        ),
      )}
      {editor !== null && editor.id === undefined ? (
        form
      ) : (
        <Button
          variant="outline"
          className="self-start max-md:h-11"
          disabled={disabled || editor !== null}
          onClick={onNew}
        >
          <Plus /> Thêm địa chỉ
        </Button>
      )}
      {ask !== null && (
        <Popup
          icon={Trash2}
          tone="danger"
          title={ask.isDefault ? "Xóa địa chỉ mặc định" : "Xóa địa chỉ"}
          text={customer.fullName}
          onClose={() => {
            setAsk(null);
          }}
        >
          <PopupBody>
            <p className="break-words">{addressLine(ask)}</p>
            {ask.isDefault && (
              <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                Đây là địa chỉ mặc định. Xóa xong, xem địa chỉ nào còn ghi Mặc định; chưa có thì bấm Đặt mặc định.
              </p>
            )}
            <p className="text-muted-foreground">Đơn đã tạo vẫn giữ địa chỉ của đơn.</p>
          </PopupBody>
          <PopupFooter
            confirm="Xóa địa chỉ"
            danger
            onCancel={() => {
              setAsk(null);
            }}
            onConfirm={() => {
              setAsk(null);
              onDelete(ask);
            }}
          />
        </Popup>
      )}
    </div>
  );
}

function AddressFields({
  editor,
  errors,
  disabled,
  onChange,
  children,
}: {
  editor: AddressEditor;
  errors: ReturnType<typeof validateAddress>;
  disabled: boolean;
  onChange: (next: AddressEditor) => void;
  children: React.ReactNode;
}) {
  const d = editor.draft;
  const set = (patch: Partial<AddressDraft>) => {
    onChange({ ...editor, draft: { ...d, ...patch } });
  };
  const text = (k: "name" | "phone" | "line", label: string, hint: string, max: number) => {
    const bad = k === "line" ? errors.address !== undefined && d.line.trim() === "" : errors[k] !== undefined;
    return (
      <Field className="gap-1.5" data-invalid={bad}>
        <FieldLabel htmlFor={`dc-${k}`}>{label}</FieldLabel>
        <Input
          id={`dc-${k}`}
          placeholder={hint}
          className={INPUT}
          maxLength={max}
          autoComplete="off"
          inputMode={k === "phone" ? "tel" : "text"}
          disabled={disabled}
          aria-invalid={bad}
          value={d[k]}
          onChange={(e) => {
            set({ [k]: e.target.value });
          }}
        />
        {k !== "line" && errors[k] !== undefined && <FieldError>{errors[k]}</FieldError>}
      </Field>
    );
  };
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-input bg-muted/50 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {text("name", "Người nhận", "Nhập tên người nhận", 120)}
        {text(
          "phone",
          "SĐT người nhận",
          isMasked(editor.oldPhone ?? "") ? "Để trống là giữ số đang che" : "VD: 0912 345 678",
          20,
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <AreaField
          label="Tỉnh, thành phố"
          value={d.provinceCode}
          disabled={disabled}
          error={errors.address !== undefined && d.provinceCode === "" ? "Chọn tỉnh, thành phố" : undefined}
          onChange={(u) => {
            // Xã thuộc tỉnh trước: bỏ.
            set({ provinceCode: u.code, wardCode: "", wardName: "" });
          }}
        />
        <AreaField
          label="Xã, phường"
          parent={d.provinceCode}
          value={d.wardCode}
          valueName={d.wardName}
          disabled={disabled || d.provinceCode === ""}
          error={errors.address !== undefined && d.wardCode === "" ? "Chọn xã, phường" : undefined}
          onChange={(u) => {
            set({ wardCode: u.code, wardName: u.name });
          }}
        />
      </div>
      {text("line", "Địa chỉ", "Số nhà, tên đường", 500)}
      {errors.address !== undefined && <FieldError>{errors.address}</FieldError>}
      {editor.id === undefined && (
        <Field orientation="horizontal" className="gap-2">
          <Checkbox
            id="dc-mac-dinh"
            checked={editor.isDefault}
            disabled={disabled}
            onCheckedChange={(v) => {
              onChange({ ...editor, isDefault: v === true });
            }}
          />
          <FieldLabel htmlFor="dc-mac-dinh">Đặt làm địa chỉ mặc định</FieldLabel>
        </Field>
      )}
      {children}
    </div>
  );
}
