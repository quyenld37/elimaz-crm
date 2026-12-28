// Các món của đợt nháp: giá, số suất, giới hạn, sửa và bỏ từng dòng.
import { Pencil, X } from "lucide-react";
import type { FlashItem } from "../../api";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import { Money, formatCount } from "../../shared/khung";
import { stockShort } from "./flashRules";

interface Props {
  items: readonly FlashItem[];
  canEdit: boolean;
  onEdit: (i: FlashItem) => void;
  onRemove: (i: FlashItem) => void;
}

/** Giá thường có thể đổi sau khi thêm món. */
const badPrice = (i: FlashItem) => i.salePrice >= i.listPrice;

function Notes({ i }: { i: FlashItem }) {
  return (
    <>
      {badPrice(i) && <span className="block text-xs text-destructive">Giá flash không thấp hơn giá thường</span>}
      {stockShort(i) > 0 && (
        <span className="block text-xs text-destructive">Kho chỉ còn {formatCount(Math.max(0, i.sellable))} cái</span>
      )}
    </>
  );
}

export function DraftItems({ items, canEdit, onEdit, onRemove }: Props) {
  const phone = useIsMobile();
  const actions = (i: FlashItem) =>
    canEdit && (
      <span className="flex justify-end gap-1">
        <Button
          variant="ghost"
          size="icon-lg"
          className="max-md:size-11"
          aria-label={`Sửa ${i.name}`}
          onClick={() => {
            onEdit(i);
          }}
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          className="max-md:size-11"
          aria-label={`Bỏ ${i.name}`}
          onClick={() => {
            onRemove(i);
          }}
        >
          <X />
        </Button>
      </span>
    );
  if (phone) {
    return (
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-2 py-3 pr-2 pl-4">
            <div className="min-w-0 flex-1">
              <div className="break-words">{i.name}</div>
              <div>
                <Money value={i.salePrice} className={cn("font-semibold", badPrice(i) && "text-destructive")} />{" "}
                <Money value={i.listPrice} className="text-xs text-foreground-mid line-through" />
              </div>
              <div className="text-small text-foreground-mid tabular-nums">
                {formatCount(i.quantity)} suất · mỗi khách {i.perCustomerLimit} · giữ {i.holdMinutes} phút
              </div>
              <Notes i={i} />
            </div>
            {actions(i)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Table>
      <TableHeader className="bg-muted">
        <TableRow>
          <TableHead className="pl-4">Món</TableHead>
          <TableHead className="text-right">Giá thường</TableHead>
          <TableHead className="text-right">Giá flash</TableHead>
          <TableHead className="text-right">Số suất</TableHead>
          <TableHead className="text-right">Mỗi khách tối đa</TableHead>
          <TableHead className="text-right">Giữ hàng</TableHead>
          {canEdit && (
            <TableHead className="pr-4">
              <span className="sr-only">Thao tác</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((i) => (
          <TableRow key={i.id} className="border-input">
            <TableCell className="min-w-56 pl-4 whitespace-normal">
              {i.name}
              <span className="block text-xs text-foreground-mid">{i.sku}</span>
              <Notes i={i} />
            </TableCell>
            <TableCell className="text-right">
              <Money value={i.listPrice} />
            </TableCell>
            <TableCell className={cn("text-right font-semibold", badPrice(i) && "text-destructive")}>
              <Money value={i.salePrice} />
            </TableCell>
            <TableCell className={cn("text-right tabular-nums", stockShort(i) > 0 && "text-destructive")}>
              {formatCount(i.quantity)}
            </TableCell>
            <TableCell className="text-right tabular-nums">{i.perCustomerLimit}</TableCell>
            <TableCell className="text-right tabular-nums">{i.holdMinutes} phút</TableCell>
            {canEdit && <TableCell className="pr-4">{actions(i)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
