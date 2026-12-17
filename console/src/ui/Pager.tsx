// Phân trang số (Task 569, mockup mục 4): cho báo cáo, nhật ký cần nhảy trang. Danh sách làm việc dùng "Tải thêm"
// của DataTable, không dùng cái này.
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button as ShadButton } from "@/components/ui/button";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Select as ShadSelect, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "./cn";
import { SEL_CONTENT, SEL_ITEM } from "./fieldStyles";
export function pageWindow(page: number, count: number): (number | "…")[] {
  const set = new Set<number>([1, count, page - 1, page, page + 1]);
  if (page <= 3) for (const n of [2, 3]) set.add(n);
  if (page >= count - 2) for (const n of [count - 1, count - 2]) set.add(n);
  const nums = [...set].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  nums.forEach((n, i) => {
    const prev = nums[i - 1];
    if (prev !== undefined && n - prev === 2) out.push(prev + 1);
    else if (prev !== undefined && n - prev > 2) out.push("…");
    out.push(n);
  });
  return out;
}

export interface PagerProps {
  /** Trang hiện tại, từ 1. */
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  pageSize?: number;
  pageSizes?: readonly number[];
  onPageSize?: (size: number) => void;
  /** Đang tải lại: khóa mọi nút. */
  disabled?: boolean;
}

// Phân trang = Pagination + Button của shadcn/ui (Task 704). Trang là nút (đổi trang tại chỗ), không phải liên kết.
const PG = "ui-pg size-8 min-h-8 min-w-8 border-rule px-0 text-small disabled:text-label";

export function Pager({ page, pageCount, onPage, pageSize, pageSizes, onPageSize, disabled = false }: PagerProps) {
  const sizeable = onPageSize !== undefined && pageSizes !== undefined && pageSize !== undefined;
  if (pageCount <= 1 && !sizeable) return null;
  return (
    <Pagination className="ui-pager mx-0 w-auto justify-start text-small" aria-label="Phân trang">
      <PaginationContent className="flex-wrap gap-1.5">
        <PaginationItem>
          <ShadButton
            variant="outline"
            className={PG}
            aria-label="Trang trước"
            disabled={disabled || page <= 1}
            onClick={() => {
              onPage(page - 1);
            }}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </ShadButton>
        </PaginationItem>
        {pageWindow(page, pageCount).map((n, i) =>
          n === "…" ? (
            <PaginationItem key={`gap${String(i)}`}>
              <span className="ui-pg-gap inline-block min-w-5 text-center" aria-hidden="true">
                …
              </span>
            </PaginationItem>
          ) : (
            <PaginationItem key={n}>
              <ShadButton
                variant="outline"
                className={cn(
                  PG,
                  n === page && "ui-pg-on border-primary bg-primary-soft font-semibold text-primary-deep",
                )}
                aria-label={`Trang ${String(n)}`}
                aria-current={n === page ? "page" : undefined}
                disabled={disabled}
                onClick={() => {
                  onPage(n);
                }}
              >
                {n}
              </ShadButton>
            </PaginationItem>
          ),
        )}
        <PaginationItem>
          <ShadButton
            variant="outline"
            className={PG}
            aria-label="Trang sau"
            disabled={disabled || page >= pageCount}
            onClick={() => {
              onPage(page + 1);
            }}
          >
            <ChevronRightIcon aria-hidden="true" />
          </ShadButton>
        </PaginationItem>
        {sizeable && (
          // Ô chọn số dòng (ca 1 Task 704): Select của shadcn, không còn menu của hệ điều hành.
          <PaginationItem className="ui-pg-size ml-2 inline-flex items-center gap-2 text-muted-foreground">
            <ShadSelect
              value={String(pageSize)}
              disabled={disabled}
              onValueChange={(v) => {
                onPageSize(Number(v));
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Số dòng mỗi trang"
                data-value={String(pageSize)}
                className="min-w-16 bg-background px-2.5 text-small text-ink data-[size=sm]:h-8"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={4} className={cn(SEL_CONTENT, "min-w-16")}>
                {pageSizes.map((n) => (
                  <SelectItem key={n} value={String(n)} data-value={String(n)} className={SEL_ITEM}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </ShadSelect>
            dòng / trang
          </PaginationItem>
        )}
      </PaginationContent>
    </Pagination>
  );
}
