// Ô gõ có danh sách gợi ý bên dưới: tìm khách theo SĐT, tìm sản phẩm. Chữ đang gõ là của nơi gọi; ở đây chỉ lo mở, đóng,
// phím mũi tên và Enter.
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Command, CommandEmpty, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";

/** Giá trị sau khi ngừng đổi 250ms. */
export function useDebounced<T>(value: T, ms = 250): T {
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

export function Suggest<T>({
  value,
  onValue,
  items,
  loading,
  empty,
  itemKey,
  disabledItem,
  render,
  onPick,
  look,
  className,
  ...input
}: {
  value: string;
  onValue: (v: string) => void;
  /** undefined: chưa có gì để gợi ý, danh sách đóng. */
  items: readonly T[] | undefined;
  loading: boolean;
  /** Câu khi không có gợi ý; bỏ trống thì đóng danh sách. */
  empty?: ReactNode;
  itemKey: (x: T) => string;
  disabledItem?: (x: T) => boolean;
  render: (x: T) => ReactNode;
  onPick: (x: T) => void;
  /** search: có kính lúp; select: ô chọn, có mũi tên xuống. */
  look?: "search" | "select";
} & Omit<ComponentProps<typeof Input>, "value" | "onChange">) {
  const [focused, setFocused] = useState(false);
  // Dòng đang chọn do ở đây giữ: danh sách bị thay bằng kết quả mới thì cmdk bỏ trống lựa chọn, Enter không làm gì.
  const [picked, setPicked] = useState("");
  const keys = (items ?? []).filter((x) => disabledItem?.(x) !== true).map(itemKey);
  const active = keys.includes(picked) ? picked : (keys[0] ?? "");
  const open = focused && (loading || (items !== undefined && (items.length > 0 || empty !== undefined)));
  return (
    <Popover open={open}>
      <Command
        shouldFilter={false}
        value={active}
        onValueChange={setPicked}
        className="relative overflow-visible bg-transparent p-0 h-auto shrink-0"
      >
        <PopoverAnchor asChild>
          <Input
            {...input}
            autoComplete="off"
            className={cn("h-9 max-md:h-11", look === "search" && "pl-9", look === "select" && "pr-9", className)}
            value={value}
            onFocus={() => {
              setFocused(true);
            }}
            // Vừa chọn xong con trỏ vẫn ở trong ô: bấm lại phải mở lại danh sách.
            // Lịch vừa đóng có thể giật con trỏ khỏi ô: lấy lại, không thì danh sách mở mà không có lúc rời ô để đóng.
            onClick={(e) => {
              e.currentTarget.focus();
              setFocused(true);
            }}
            onBlur={() => {
              setFocused(false);
            }}
            onChange={(e) => {
              setFocused(true);
              onValue(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && open) {
                e.stopPropagation();
                setFocused(false);
              }
            }}
          />
        </PopoverAnchor>
        {look === "search" && (
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        )}
        {look === "select" && (
          <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        )}
        <PopoverContent
          align="start"
          // Vừa đóng là ẩn (không dùng invisible, bị trễ theo duration): chữ đã bị xóa, khung đang mờ dần sẽ nháy câu 'không khớp ""'.
          className={cn("w-(--radix-popover-trigger-width) min-w-72 p-1", !open && "hidden")}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
          }}
          // Bấm vào gợi ý không được lấy mất con trỏ của ô, nếu không danh sách đóng trước khi nhận cú bấm.
          onMouseDown={(e) => {
            e.preventDefault();
          }}
        >
          <CommandList className="max-h-80">
            {loading && items === undefined ? (
              <div className="flex justify-center py-6">
                <Spinner />
              </div>
            ) : (
              <CommandEmpty className="py-6 text-center text-muted-foreground">{empty}</CommandEmpty>
            )}
            {(items ?? []).map((x) => (
              <CommandItem
                key={itemKey(x)}
                value={itemKey(x)}
                disabled={disabledItem?.(x) ?? false}
                onSelect={() => {
                  onPick(x);
                  setFocused(false);
                }}
              >
                {render(x)}
              </CommandItem>
            ))}
          </CommandList>
        </PopoverContent>
      </Command>
    </Popover>
  );
}
