// Ô gõ để tìm rồi chọn (Lên đơn: khách, sản phẩm, xã/phường; Kho: nhà cung cấp): Combobox của shadcn, kết quả do máy chủ lọc
// (filter={null}); chọn xong thì ô trống lại để tìm tiếp. ↑ ↓ Enter, Esc của Combobox.
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Search } from "lucide-react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { InputGroupAddon } from "@/components/ui/input-group";

/** Chờ người dùng gõ xong (ms) rồi mới gọi máy chủ. */
export const SEARCH_DELAY_MS = 250;

/** `value` sau khi đứng yên `ms`. */
export function useDebounced<T>(value: T, ms = SEARCH_DELAY_MS): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => {
      setV(value);
    }, ms);
    return () => {
      clearTimeout(t);
    };
  }, [value, ms]);
  return v;
}

export interface SearchPickProps<T> {
  id?: string;
  label: string;
  placeholder: string;
  text: string;
  onText: (s: string) => void;
  items: readonly T[];
  itemKey: (it: T) => string;
  /** Dòng gợi ý. */
  render: (it: T) => ReactNode;
  onPick: (it: T) => void;
  disabled?: (it: T) => boolean;
  /** Câu khi không có gợi ý (đang tìm, gõ thêm, không thấy, lỗi); null: đóng danh sách. */
  status: string | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  inputDisabled?: boolean;
}

export function SearchPick<T>({ inputRef, ...p }: SearchPickProps<T>) {
  return (
    <Combobox<T>
      items={p.items}
      filter={null}
      value={null}
      inputValue={p.text}
      itemToStringLabel={p.itemKey}
      isItemEqualToValue={(a, b) => p.itemKey(a) === p.itemKey(b)}
      onInputValueChange={(v, d) => {
        // Chỉ chữ người dùng gõ: Combobox tự xóa chữ khi đóng danh sách mà không chọn ("input-clear"), bỏ qua để
        // không xóa xã/phường đã chọn khi chỉ bấm vào rồi rời ô.
        if (d.reason === "input-change") p.onText(v);
      }}
      onValueChange={(v) => {
        if (v !== null) p.onPick(v);
      }}
    >
      <ComboboxInput
        id={p.id}
        ref={inputRef}
        aria-label={p.label}
        placeholder={p.placeholder}
        autoComplete="off"
        maxLength={100}
        showTrigger={false}
        disabled={p.inputDisabled}
        className="w-full"
      >
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
      </ComboboxInput>
      {(p.items.length > 0 || p.status !== null) && (
        <ComboboxContent>
          <ComboboxEmpty>{p.status}</ComboboxEmpty>
          <ComboboxList>
            {(it: T) => (
              <ComboboxItem
                key={p.itemKey(it)}
                value={it}
                disabled={p.disabled?.(it) ?? false}
                className="items-start py-1.5"
              >
                {p.render(it)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      )}
    </Combobox>
  );
}
