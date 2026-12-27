// Các dòng của phiếu kho đang soạn: rộng thì thành bảng, hẹp thì mỗi món một thẻ có nhãn trên từng ô.
import { X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money, MoneyInput, Thumb } from "../../shared/khung";
import type { VariantStock } from "../../shared/productRows";
import { formatUnits, lineCost, type EditLine } from "./documentRules";

export interface LineItem {
  productCode: string;
  name: string;
  color: string;
  size: string;
  sku: string;
  image?: string;
}

export function DocLines({
  lines,
  items,
  stock,
  errors,
  showPrice,
  showAvailable,
  disabled,
  readOnly = false,
  canRemove = () => true,
  onChange,
  onRemove,
}: {
  lines: readonly EditLine[];
  items: Readonly<Record<string, LineItem>>;
  /** Tồn ở kho đã chọn; chưa biết thì không có. */
  stock: Readonly<Record<string, VariantStock>>;
  errors: Readonly<Record<string, string>>;
  showPrice: boolean;
  /** Phiếu xuất: thêm cột Có thể bán cạnh SL. */
  showAvailable: boolean;
  disabled: boolean;
  /** Không được đổi số lượng, giá. */
  readOnly?: boolean;
  /** Dòng không bỏ được thì không có nút bỏ. */
  canRemove?: (variantId: string) => boolean;
  onChange: (variantId: string, patch: Partial<EditLine>) => void;
  onRemove: (variantId: string) => void;
}) {
  const cols = cn(
    "@2xl:grid @2xl:items-center @2xl:gap-3 @2xl:px-3",
    showPrice
      ? "@2xl:grid-cols-[minmax(0,1fr)_3.5rem_8.5rem_5rem_7rem_2rem]"
      : showAvailable
        ? "@2xl:grid-cols-[minmax(0,1fr)_3.5rem_6rem_5rem_2rem]"
        : "@2xl:grid-cols-[minmax(0,1fr)_3.5rem_5rem_2rem]",
  );
  const label = "text-xs text-foreground-mid @2xl:hidden";
  return (
    <div className="@container overflow-hidden rounded-lg border">
      <div className={cn("hidden border-b bg-muted py-2 text-small font-semibold text-foreground-mid", cols)}>
        <span>Sản phẩm</span>
        <span className="text-right">Số tồn</span>
        {showAvailable && <span className="text-right">Có thể bán</span>}
        {showPrice && <span className="text-right">Giá</span>}
        <span className="text-center">SL</span>
        {showPrice && <span className="text-right">Thành tiền</span>}
        <span />
      </div>
      <ul className="divide-y">
        {lines.map((l) => {
          const item = items[l.variantId];
          // Màu, size đứng dòng riêng: tên dài bị cắt cũng không mất.
          const option = [item?.color, item?.size].filter((x) => x !== undefined && x !== "").join(" - ");
          const name = [item?.name, option].filter((x) => x !== undefined && x !== "").join(" - ");
          const bad = errors[l.variantId];
          const have = stock[l.variantId];
          const count = (title: string, n: number | undefined) => (
            <div className="flex flex-col gap-1 @2xl:text-right">
              <span className={label}>{title}</span>
              <span className="flex h-9 items-center tabular-nums max-md:h-11 @2xl:justify-end">
                {n === undefined ? "—" : formatUnits(n)}
              </span>
            </div>
          );
          const total = lineCost(l);
          const remove = (className: string) => (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Bỏ ${name}`}
              className={className}
              disabled={disabled}
              onClick={() => {
                onRemove(l.variantId);
              }}
            >
              <X />
            </Button>
          );
          return (
            <li
              key={l.variantId}
              className={cn(
                "grid gap-2 p-3",
                showPrice
                  ? "grid-cols-[3.5rem_minmax(0,1fr)_4.5rem]"
                  : showAvailable
                    ? "grid-cols-[3.5rem_5.5rem_minmax(0,1fr)]"
                    : "grid-cols-[3.5rem_minmax(0,1fr)]",
                cols,
              )}
            >
              <div className="col-span-full flex min-w-0 items-center gap-3 @2xl:col-span-1">
                <Thumb src={item?.image} className="size-12" />
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 font-medium">{item?.name}</div>
                  <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid">
                    {option !== "" && `${option}${item?.sku ? " · " : ""}`}
                    <span className="inline-block">{item?.sku}</span>
                  </div>
                  {bad !== undefined && <div className="text-xs text-destructive">{bad}</div>}
                </div>
                {canRemove(l.variantId) && remove("self-start @2xl:hidden")}
              </div>
              {count("Số tồn", have?.onHand)}
              {showAvailable && count("Có thể bán", have?.available)}
              {showPrice && (
                <div className="flex flex-col gap-1">
                  <span className={label}>Giá</span>
                  <MoneyInput
                    label={`Giá nhập ${name}`}
                    placeholder="0"
                    value={l.cost}
                    disabled={disabled || readOnly}
                    invalid={bad !== undefined}
                    onChange={(cost) => {
                      onChange(l.variantId, { cost });
                    }}
                  />
                </div>
              )}
              <div className="flex flex-col gap-1">
                <span className={label}>SL</span>
                <Input
                  aria-label={`Số lượng ${name}`}
                  aria-invalid={bad !== undefined}
                  inputMode="numeric"
                  placeholder="1"
                  className="h-9 text-center tabular-nums max-md:h-11"
                  disabled={disabled || readOnly}
                  value={l.qty}
                  onChange={(e) => {
                    onChange(l.variantId, { qty: e.target.value });
                  }}
                />
              </div>
              {showPrice && (
                <div className="col-span-full flex items-center justify-between gap-2 @2xl:col-span-1 @2xl:justify-end">
                  <span className={label}>Thành tiền</span>
                  {total === null ? <span>—</span> : <Money value={total} />}
                </div>
              )}
              {canRemove(l.variantId) ? remove("hidden @2xl:inline-flex") : <span className="hidden @2xl:block" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
