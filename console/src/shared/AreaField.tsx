// Ô chọn tỉnh, phường xã theo danh mục hai cấp: form đơn và form khách.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listAdminUnits } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Suggest, useDebounced } from "./khung";

/** Ô chọn tỉnh hoặc xã, gõ để lọc. */
export function AreaField({
  label,
  parent,
  value,
  valueName,
  disabled,
  error,
  onChange,
}: {
  label: string;
  /** undefined: danh sách tỉnh. */
  parent?: string;
  value: string;
  valueName?: string | undefined;
  disabled: boolean;
  error: string | undefined;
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
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();
  const items = units.data?.items.filter((u) => text === null || plain(u.name).includes(plain(text.trim())));
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Suggest
        id={id}
        disabled={disabled}
        aria-invalid={error !== undefined}
        look="select"
        placeholder={
          parent === undefined ? "Chọn tỉnh, thành phố" : parent === "" ? "Chọn tỉnh trước" : "Chọn xã, phường"
        }
        value={text ?? (value === "" ? "" : chosen)}
        onValue={setText}
        items={items}
        loading={units.isPending || (items?.length === 0 && (q !== typed || units.isPlaceholderData))}
        empty={units.isError ? "Chưa tải được danh sách, thử lại sau" : "Không có tên này"}
        itemKey={(u) => u.code}
        render={(u) => u.name}
        onBlurCapture={() => {
          // Gõ dở mà không chọn: trả ô về lựa chọn đang có.
          setText(null);
        }}
        onPick={(u) => {
          setText(null);
          onChange(u);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
