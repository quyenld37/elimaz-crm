// Mảnh của form Thêm đơn bản gọn trong khung phải Hộp chat (docs/plan/hop-chat.md, việc 4): khối phẳng, nút Sửa, dòng mục
// còn khóa và một món hàng. OrderForm.tsx giữ mọi chữ đang gõ; ở đây chỉ nhớ cái gì đang mở.
import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Lock, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { LockedItems, Money, MoneyInput, Thumb, formatCount, parseMoney } from "../../shared/khung";
import type { EditLine } from "./formRules";
import { CampaignNote, DiscountInput, RemoveButton, Stepper, StockChip } from "./lineInputs";

export function Block({
  title,
  note,
  aside,
  children,
}: {
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-b px-4 py-3">
      <div className="mb-1.5 flex min-h-8 items-center gap-2">
        <h3 className="shrink-0 text-base font-semibold">{title}</h3>
        {note}
        <div className="ml-auto flex shrink-0 items-center gap-2">{aside}</div>
      </div>
      {children}
    </section>
  );
}

/** Nút mở, thu phần sửa của một khối. */
export function FoldButton({ open, what, onToggle }: { open: boolean; what: string; onToggle: () => void }) {
  return (
    <Button
      variant={open ? "ghost" : "outline"}
      size="sm"
      className={cn("max-md:h-11", open && "text-primary-strong")}
      aria-expanded={open}
      aria-label={`${open ? "Thu gọn" : "Sửa"} ${what}`}
      onClick={onToggle}
    >
      {open ? <ChevronUp /> : <Pencil />} {open ? "Thu gọn" : "Sửa"}
    </Button>
  );
}

/** Các mục còn khóa gom vào một dòng, bấm mới hiện đủ tên. */
export function LaterLine({ text, items }: { text: string; items: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2.5 h-6 self-start text-xs font-normal text-muted-foreground max-md:h-11"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Lock /> {text} {open ? <ChevronUp /> : <ChevronDown />}
      </Button>
      {open && <LockedItems items={items} />}
    </div>
  );
}

/** Một món: số lượng sửa ngay, bấm vào tiền mới hiện ô giá và chiết khấu. */
export function CompactLine({
  line: l,
  qty,
  off,
  bad,
  disabled,
  canPrice,
  canDiscount,
  onLine,
  onRemove,
}: {
  line: EditLine;
  qty: number;
  /** Tiền chiết khấu của cả dòng. */
  off: number;
  bad: string | undefined;
  disabled: boolean;
  canPrice: boolean;
  canDiscount: boolean;
  onLine: (patch: Partial<EditLine>) => void;
  onRemove: () => void;
}) {
  const [opened, setOpened] = useState(false);
  const badPrice = parseMoney(l.priceText) === null;
  const canEdit = canPrice || canDiscount;
  const open = canEdit && (opened || badPrice);
  const total = qty * l.price - off;
  const sum = <Money value={total} className="font-semibold" />;
  return (
    <div className="flex gap-2.5 border-t py-2">
      <Thumb src={l.thumb} className="size-11" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 font-medium">{l.name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-foreground-mid">
              <span className="truncate">{l.sku}</span>
              <StockChip available={l.available} qty={qty} />
            </div>
            <CampaignNote campaign={l.campaign} />
          </div>
          <RemoveButton name={l.name} disabled={disabled} className="-mt-1 -mr-2 max-md:size-11" onClick={onRemove} />
        </div>
        {bad !== undefined && (
          <div data-bad="true" className="mt-0.5 text-xs text-destructive">
            {bad}
          </div>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="w-28 shrink-0">
            <Stepper
              name={l.name}
              className="h-8 max-md:h-11"
              value={l.qty}
              disabled={disabled}
              invalid={bad !== undefined && !badPrice}
              onChange={(q) => {
                onLine({ qty: q });
              }}
            />
          </div>
          <div className="ml-auto flex items-center gap-2 text-xs text-foreground-mid">
            {off > 0 ? (
              <Money value={qty * l.price} className="line-through" />
            ) : (
              qty > 1 && (
                <span>
                  <Money value={l.price} />
                  /cái
                </span>
              )
            )}
            {canEdit ? (
              <Button
                variant="ghost"
                size="sm"
                className="-mr-2 px-2 text-sm text-foreground max-md:h-11"
                disabled={disabled}
                aria-expanded={open}
                aria-label={`Sửa giá, chiết khấu ${l.name}`}
                onClick={() => {
                  setOpened(!open);
                }}
              >
                {sum} {open ? <ChevronUp /> : <Pencil className="text-muted-foreground" />}
              </Button>
            ) : (
              <span className="text-sm text-foreground">{sum}</span>
            )}
          </div>
        </div>
        {open && (
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-foreground-mid">Giá bán</span>
              {canPrice ? (
                <MoneyInput
                  label={`Giá bán ${l.name}`}
                  placeholder="VD: 399.000"
                  value={l.priceText}
                  disabled={disabled}
                  invalid={badPrice}
                  onChange={(priceText) => {
                    // Xóa trắng để gõ lại: ô vẫn mở khi số mới đã đúng.
                    setOpened(true);
                    onLine({ priceText, price: parseMoney(priceText) ?? l.price });
                  }}
                />
              ) : (
                <Money value={l.price} />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-foreground-mid">Chiết khấu</span>
              {canDiscount ? (
                <DiscountInput
                  label={`Chiết khấu ${l.name}`}
                  value={l.discount}
                  disabled={disabled}
                  onChange={(discount) => {
                    onLine({ discount });
                  }}
                />
              ) : (
                <Money value={off} />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export const countText = (n: number) => `${formatCount(n)} món`;
