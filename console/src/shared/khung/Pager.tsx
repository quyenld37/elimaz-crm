// Chân danh sách: đang xem dòng nào, số dòng mỗi trang, Trước / Sau.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCount } from "./format";

export const SIZES = ["20", "50", "100"] as const;
/** Số dòng trên đường link (`?dong=`): mặc định 50 thì bỏ. */
export const sizeParam = (v: string) => ({ dong: v === "50" ? "" : v });

/** Nút Trước / Sau của danh sách phân trang theo con trỏ; hết trang thì undefined để nút khóa. */
export function pageNav(cursors: readonly string[], next: string | undefined, goTo: (cursors: string[]) => void) {
  return {
    onPrev:
      cursors.length === 0
        ? undefined
        : () => {
            goTo(cursors.slice(0, -1));
          },
    onNext:
      next === undefined
        ? undefined
        : () => {
            goTo([...cursors, next]);
          },
  };
}

/** Dòng đang xem của danh sách phân trang theo con trỏ: đã qua mấy trang, mỗi trang mấy dòng, trang này có mấy dòng. */
export function pageRange(pagesBefore: number, size: string, count: number) {
  const start = pagesBefore * Number(size);
  return { from: start + 1, to: start + count, total: undefined };
}

export function Pager({
  from,
  to,
  total,
  size,
  onSize,
  onPrev,
  onNext,
}: {
  from: number;
  to: number;
  total: number | undefined;
  size: string;
  onSize: (v: string) => void;
  onPrev: (() => void) | undefined;
  onNext: (() => void) | undefined;
}) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-t px-4 py-2.5">
      <span className="mr-auto text-small text-muted-foreground tabular-nums">
        {formatCount(from)} - {formatCount(to)}
        {total !== undefined && ` / ${formatCount(Math.max(total, to))}`}
      </span>
      <Select value={size} onValueChange={onSize}>
        <SelectTrigger aria-label="Số dòng mỗi trang" size="sm" className="max-md:hidden">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SIZES.map((s) => (
            <SelectItem key={s} value={s}>
              {s} dòng
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex gap-2">
        <Button variant="outline" disabled={onPrev === undefined} onClick={onPrev}>
          <ChevronLeft /> Trước
        </Button>
        <Button variant="outline" disabled={onNext === undefined} onClick={onNext}>
          Sau <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
