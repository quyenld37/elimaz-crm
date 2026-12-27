// Hàng đầu của khung to (FullDialog) và phần thân lúc chưa có dữ liệu.
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { ApiError } from "../../app/errors";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock } from "./blocks";

/** Tên, nhãn, nút việc và nút Đóng. `className`: căn hàng, đường kẻ dưới. */
export function DialogBar({
  onClose,
  className,
  children,
}: {
  onClose: () => void;
  className: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex shrink-0 gap-2 bg-background px-4 py-2.5 md:px-6", className)}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{children}</div>
      <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

/** Thân khung khi chưa có dữ liệu: không tìm thấy (404), lỗi có nút thử lại, hoặc `children` là khung xương đang tải. */
export function DialogPending({
  q,
  what,
  missing,
  onClose,
  children,
}: {
  q: { isError: boolean; error: unknown; refetch: () => unknown };
  what: string;
  missing: { title: string; text: string };
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
      {q.error instanceof ApiError && q.error.status === 404 ? (
        <EmptyBlock
          {...missing}
          action={
            <Button variant="outline" onClick={onClose}>
              Về danh sách
            </Button>
          }
        />
      ) : q.isError ? (
        <ErrorBlock error={q.error} what={what} onRetry={() => void q.refetch()} />
      ) : (
        children
      )}
    </div>
  );
}
