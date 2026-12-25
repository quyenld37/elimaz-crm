// Thanh bộ lọc, chip lọc và khung đang tải dùng chung của hai tab ở /kho/phieu.
import type { ReactNode } from "react";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { type Choice, FilterSelect, LockedItem, RANGES, RANGE_TEXT, SearchBox, TEXT_LATER } from "../../shared/khung";
import { CODE_MAX, DEFAULT_RANGE, DIRECTIONS, KIND_OPTIONS, type Filters } from "./moveFilters";

function ActionMenu({ actions }: { actions: readonly string[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg">
          Thao tác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {actions.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Toolbar({
  f,
  phone,
  code,
  onCode,
  warehouses,
  menu,
  actions,
  product,
}: {
  f: Filters;
  phone: boolean;
  code: string;
  onCode: (v: string) => void;
  warehouses: readonly Choice[];
  menu: ReactNode;
  /** Mục trong "Thao tác", đều đang khóa. */
  actions: readonly string[];
  /** Ô lọc sản phẩm, chỉ tab Sản phẩm xuất nhập kho có. */
  product?: ReactNode;
}) {
  const warehouse = (
    <FilterSelect
      label="Kho hàng"
      value={f.warehouse}
      options={warehouses}
      onChange={(v) => {
        f.set({ kho: v });
      }}
    />
  );
  const direction = (
    <FilterSelect
      label="Loại"
      value={f.direction?.id ?? ""}
      options={DIRECTIONS}
      onChange={(v) => {
        f.set({ loai: v });
      }}
    />
  );
  const kind = (
    <FilterSelect
      label="Kiểu"
      value={f.source ?? ""}
      options={KIND_OPTIONS}
      onChange={(v) => {
        f.set({ kieu: v });
      }}
    />
  );
  // Đang tìm theo ID thì tìm mọi ngày: ô Ngày nói đúng như vậy.
  const searching = code.trim() !== "";
  const range = (
    <Select
      value={searching ? "all" : f.range}
      disabled={searching}
      onValueChange={(v) => {
        f.set({ ky: v === DEFAULT_RANGE ? "" : v });
      }}
    >
      <SelectTrigger aria-label="Ngày" className="data-[size=default]:h-9 max-md:flex-1 md:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {RANGES.map((r) => (
          <SelectItem key={r} value={r}>
            {RANGE_TEXT[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const id = (
    <SearchBox
      label="ID"
      placeholder="ID"
      maxLength={CODE_MAX}
      value={code}
      onChange={onCode}
      className="min-w-28 flex-1 md:w-40 md:flex-none"
    />
  );
  if (phone) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
        {id}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="lg">
              <SlidersHorizontal /> Lọc
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="flex w-72 flex-col gap-3">
            {warehouse}
            {direction}
            {kind}
          </PopoverContent>
        </Popover>
        <div className="flex w-full">{range}</div>
        {product}
      </div>
    );
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
      {warehouse}
      {id}
      {direction}
      {kind}
      {range}
      {product}
      <div className="ml-auto flex gap-2">
        <ActionMenu actions={actions} />
        {menu}
      </div>
    </div>
  );
}

export function Chips({
  chips,
  onRemove,
  onClear,
}: {
  chips: readonly { key: string; text: string }[];
  onRemove: (key: string) => void;
  onClear: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 pb-3">
      {chips.map((c) => (
        <Button
          key={c.key}
          variant="secondary"
          size="sm"
          className="max-w-full rounded-full pr-2 pl-3 text-xs"
          aria-label={`Bỏ lọc ${c.text}`}
          onClick={() => {
            onRemove(c.key);
          }}
        >
          <span className="truncate">{c.text}</span> <X />
        </Button>
      ))}
      <Button variant="link" size="sm" className="text-xs" onClick={onClear}>
        Xóa lọc
      </Button>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="divide-y" role="status" aria-label={label}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-16 items-center gap-6 px-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
