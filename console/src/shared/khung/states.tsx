// Khối trạng thái của giao diện mới (Task 716): trống, lỗi (có Thử lại và mã yêu cầu), không có quyền (403), đang tải.
// Lỗi và 403 không bao giờ vẽ như dữ liệu rỗng hay bảng cũ (bẫy Task 48, 325, 330). Ghép từ Empty, Alert, Skeleton của shadcn.
import type { ReactNode } from "react";
import { AlertTriangle, Lock, RotateCw, SearchX } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";

export function EmptyBlock({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text !== undefined && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** Lỗi tải: nói rõ không tải được gì, dữ liệu cũ không hiện, có Thử lại và mã yêu cầu để báo kỹ thuật. */
export function ErrorBlock({ what, requestId, onRetry }: { what: string; requestId?: string; onRetry?: () => void }) {
  return (
    <Empty className="py-12" role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="bg-st-red-bg text-st-red-fg">
          <AlertTriangle />
        </EmptyMedia>
        <EmptyTitle>Không tải được {what}</EmptyTitle>
        <EmptyDescription>
          Máy chủ đang bận hoặc mất kết nối. Dữ liệu cũ không hiện để tránh nhầm.
          {requestId !== undefined && (
            <>
              {" "}
              Mã yêu cầu: <span className="font-mono">{requestId}</span>.
            </>
          )}
        </EmptyDescription>
      </EmptyHeader>
      {onRetry !== undefined && (
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCw />
            Thử lại
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

export function ForbiddenBlock({ what }: { what: string }) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Lock />
        </EmptyMedia>
        <EmptyTitle>Bạn chưa có quyền xem {what}</EmptyTitle>
        <EmptyDescription>Nhờ chủ shop cấp quyền ở Cài đặt → Nhân viên nếu cần dùng màn này.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** Khung xương đang tải: các dòng xám đúng nhịp dòng bảng. */
export function LoadingLines({ rows = 8, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)} aria-busy="true" aria-label="Đang tải">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-row items-center gap-3 border-b px-3">
          <Skeleton className="size-4" />
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className={cn("h-3.5", i % 3 === 0 ? "w-1/2" : i % 3 === 1 ? "w-1/3" : "w-2/5")} />
          <Skeleton className="ml-auto h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Đang lưu (chữ nhỏ cạnh nút, không chặn cả màn). */
export function Saving({ text = "Đang lưu…" }: { text?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
      <Spinner />
      {text}
    </span>
  );
}

/** Một dòng báo lỗi đỏ trong form hay khung phải (lỗi máy chủ, máy chủ chặn); `action` là nút đi kèm (Tải lại). */
export function ErrorLine({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTriangle />
      <AlertTitle className="line-clamp-none wrap-anywhere">{text}</AlertTitle>
      {action !== undefined && <AlertDescription>{action}</AlertDescription>}
    </Alert>
  );
}
