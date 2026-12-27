// Ô chọn tỉnh, phường xã theo danh mục hai cấp: form đơn và form khách.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listAdminUnits } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { cn } from "cn";
import { Suggest, useDebounced } from "./khung";

/** Ô chọn tỉnh hoặc xã, gõ để lọc. */
export function AreaField({
  label,
  parent,
  value,
  valueName,
  disabled,
  error,
  bare = false,
  onChange,
}: {
  label: string;
  /** undefined: danh sách tỉnh. */
  parent?: string;
  value: string;
  valueName?: string | undefined;
  disabled: boolean;
  error: string | undefined;
  /** Khung hẹp: tên ô nằm trong ô, không có nhãn phía trên. */
  bare?: boolean;
  onChange: (u: { code: string; name: string }) => void;
}) {
  const id = parent === undefined ? "khach-tinh" : "khach-xa";
  const [text, setText] = useState<string | null>(null);
  // Máy chủ trả tối đa 50 xã một lần: gửi chữ đang gõ để tìm trong cả tỉnh. Tỉnh thì trả đủ, lọc tại chỗ.
  const typed = parent === undefined ? "" : (text?.trim() ?? "");
  const q = useDebounced(typed);
  const units = useQuery({
    queryKey: queryKey("customer.admin-units", parent ?? "", q),
    enabled: parent !== "",
    staleTime: Infinity,
    // Đang tìm thì giữ danh sách cũ của đúng tỉnh này.
    placeholderData: (previous, from) => (from?.queryKey[1] === (parent ?? "") ? previous : undefined),
    queryFn: () =>
      unwrap(listAdminUnits(parent === undefined ? {} : { query: { parent, ...(q === "" ? {} : { q }) } })),
  });
  const chosen = units.data?.items.find((u) => u.code === value)?.name ?? valueName ?? "";
  const empty = units.data?.items.every((u) => !matches(u.name, text)) === true;
  return (
    <UnitSelect
      id={id}
      label={label}
      bare={bare}
      placeholder={
        parent === undefined ? "Chọn tỉnh, thành phố" : parent === "" ? "Chọn tỉnh trước" : "Chọn xã, phường"
      }
      value={value === "" ? "" : chosen}
      text={text}
      onText={setText}
      units={units.data?.items}
      loading={units.isPending || (empty && (q !== typed || units.isPlaceholderData))}
      failed={units.isError}
      disabled={disabled}
      error={error}
      onPick={onChange}
    />
  );
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();
const matches = (name: string, text: string | null) => text === null || plain(name).includes(plain(text.trim()));

/** Ô chọn một đơn vị trong `units`, gõ không dấu để lọc. `text`: chữ đang gõ, null là đang hiện lựa chọn `value`. */
export function UnitSelect<T extends { code: string; name: string }>({
  id,
  label,
  bare,
  placeholder,
  value,
  text,
  onText,
  units,
  loading,
  failed,
  disabled,
  error,
  onPick,
}: {
  id: string;
  label: string;
  /** Khung hẹp: tên ô nằm trong ô, không có nhãn phía trên. */
  bare: boolean;
  placeholder: string;
  value: string;
  text: string | null;
  onText: (text: string | null) => void;
  units: readonly T[] | undefined;
  loading: boolean;
  failed: boolean;
  disabled: boolean;
  error: string | undefined;
  onPick: (u: T) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id} className={cn(bare && "sr-only")}>
        {label}
      </FieldLabel>
      <Suggest
        id={id}
        disabled={disabled}
        aria-invalid={error !== undefined}
        look="select"
        placeholder={bare ? label : placeholder}
        value={text ?? value}
        onValue={onText}
        items={units?.filter((u) => matches(u.name, text))}
        loading={loading}
        empty={failed ? "Chưa tải được danh sách, thử lại sau" : "Không có tên này"}
        itemKey={(u) => u.code}
        render={(u) => u.name}
        onBlurCapture={() => {
          // Gõ dở mà không chọn: trả ô về lựa chọn đang có.
          onText(null);
        }}
        onPick={(u) => {
          onText(null);
          onPick(u);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/** Địa chỉ thành một dòng chữ: "12 Hàng Bông, Phường Hoàn Kiếm, Hà Nội". Tên xã không có sẵn thì tra danh mục. */
export function useAreaText(
  a: { line: string; provinceCode: string; wardCode: string; wardName?: string | undefined },
  enabled: boolean,
): string {
  const load = (parent: string) => ({
    queryKey: queryKey("customer.admin-units", parent, ""),
    staleTime: Infinity,
    queryFn: () => unwrap(listAdminUnits(parent === "" ? {} : { query: { parent } })),
  });
  const provinces = useQuery({ ...load(""), enabled: enabled && a.provinceCode !== "" });
  const known = a.wardName !== undefined && a.wardName !== "";
  const wards = useQuery({
    ...load(a.provinceCode),
    enabled: enabled && a.provinceCode !== "" && a.wardCode !== "" && !known,
  });
  const ward = known ? a.wardName : wards.data?.items.find((u) => u.code === a.wardCode)?.name;
  const province = provinces.data?.items.find((u) => u.code === a.provinceCode)?.name;
  return [a.line.trim(), ward, province].filter((x) => x !== undefined && x !== "").join(", ");
}
