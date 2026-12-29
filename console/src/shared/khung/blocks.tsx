// Mảnh nhỏ mọi màn đều dùng: đầu màn, thẻ khối, số tiền, ảnh món, và các trạng thái tải / trống / lỗi.
import type { ReactNode } from "react";
import { CircleAlert, ImageOff, Inbox, Lock, type LucideIcon } from "lucide-react";
import { ApiError, readErrorMessage } from "../../app/errors";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
import { formatCount } from "./format";

/** Đầu màn: tiêu đề 24px, một dòng phụ, nút việc chính bên phải. */
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-3">
      <div className="mr-auto min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {sub !== undefined && <p className="text-small text-muted-foreground tabular-nums">{sub}</p>}
      </div>
      {actions}
    </header>
  );
}

/** Thẻ khối: tiêu đề 16px trên đường kẻ. */
export function Section({
  title,
  aside,
  children,
  className,
  outer,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lớp đặt chỗ của cả thẻ trong lưới. */
  outer?: string;
}) {
  return (
    <Card className={cn("gap-0 py-0", outer)}>
      <CardHeader className="items-center border-b py-3 [.border-b]:pb-3">
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
        {aside !== undefined && <CardAction className="row-span-1 self-center">{aside}</CardAction>}
      </CardHeader>
      <CardContent className={cn("py-4", className)}>{children}</CardContent>
    </Card>
  );
}

/** Tiền: số đều cột, chữ "đ" nhạt hơn số. */
export function Money({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap tabular-nums", className)}>
      {value < 0 && "−"}
      {formatCount(Math.abs(value))}
      <span className="ml-px font-normal text-muted-foreground">đ</span>
    </span>
  );
}

export function Thumb({ src, className }: { src: string | undefined; className?: string }) {
  const box = cn("size-10 shrink-0 rounded-lg bg-muted", className);
  if (src === undefined) {
    return (
      <span className={cn(box, "grid place-items-center text-muted-foreground")}>
        <ImageOff className="size-4" aria-hidden />
      </span>
    );
  }
  return <img src={src} alt="" loading="lazy" className={cn(box, "object-cover object-top")} />;
}

export function EmptyBlock({
  title,
  text,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <Empty className="py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text !== undefined && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** Không đọc được dữ liệu: 403 nói thiếu quyền, còn lại nói lý do và cho thử lại. */
export function ErrorBlock({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  if (error instanceof ApiError && error.status === 403) {
    return <EmptyBlock icon={Lock} title={`Bạn chưa được xem ${what}`} text="Cần thì nhờ Chủ shop cấp quyền." />;
  }
  const id = error instanceof ApiError ? error.requestId : null;
  return (
    <EmptyBlock
      icon={CircleAlert}
      title={`Chưa tải được ${what}`}
      text={`${readErrorMessage(error)}${typeof id === "string" && id !== "" ? ` (mã ${id})` : ""}`}
      action={
        <Button variant="outline" onClick={onRetry}>
          Thử lại
        </Button>
      }
    />
  );
}

export function LoadingLines({ n = 3 }: { n?: number }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Đang tải">
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} className={cn("h-4", i % 3 === 2 ? "w-1/2" : "w-full")} />
      ))}
    </div>
  );
}

/** Danh sách chưa có dữ liệu: lỗi có nút thử lại, không thì khung đang tải. */
export function ListPending({
  list,
  what,
}: {
  list: { isError: boolean; error: unknown; refetch: () => unknown };
  what: string;
}) {
  if (list.isError) return <ErrorBlock error={list.error} what={what} onRetry={() => void list.refetch()} />;
  return (
    <div className="p-4">
      <LoadingLines n={9} />
    </div>
  );
}

/** Danh sách đơn, sản phẩm đang tải: tám dòng cao như dòng thật; `children` là các ô xương của một dòng. */
export function RowsLoading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="divide-y" role="status" aria-label={label}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-20 items-center gap-6 px-4">
          {children}
        </div>
      ))}
    </div>
  );
}

/** Bảng đang tải: tám dòng xương. */
export function TableLoading() {
  return (
    <div className="flex flex-col gap-4 p-4" role="status" aria-label="Đang tải">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** Mã bấm được trong bảng, thẻ: mở chi tiết của mã đó. */
export function CodeLink({ code, onOpen }: { code: string; onOpen: () => void }) {
  return (
    <Button variant="link" className="h-auto p-0 font-semibold tabular-nums" onClick={onOpen}>
      {code}
    </Button>
  );
}

/** Một cặp nhãn, giá trị trong <dl>. */
export function Fact({
  label,
  children,
  className,
  labelClassName,
  valueClassName,
}: {
  label: string;
  children: ReactNode;
  className: string;
  labelClassName: string;
  valueClassName: string;
}) {
  return (
    <div className={className}>
      <dt className={labelClassName}>{label}</dt>
      <dd className={valueClassName}>{children}</dd>
    </div>
  );
}

/** Thông tin nhỏ: nhãn trên, giá trị dưới. */
export const SmallFact = (p: { label: string; children: ReactNode }) => (
  <Fact {...p} className="min-w-0" labelClassName="text-xs text-foreground-mid" valueClassName="mt-0.5 tabular-nums" />
);
