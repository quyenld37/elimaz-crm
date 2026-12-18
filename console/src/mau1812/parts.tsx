// Mảnh dùng chung của trang mẫu (Task 715): nhãn trạng thái màu Radix, số tiền, khối trống / lỗi / đang tải.
import type { ReactNode } from "react";
import { AlertTriangle, RotateCw, SearchX } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "cn";
import { money, statusOf, type Huong, type Tone } from "./data";

const TONE: Record<Tone, string> = {
  gray: "bg-st-gray-bg text-st-gray-fg border-st-gray-line",
  blue: "bg-st-blue-bg text-st-blue-fg border-st-blue-line",
  amber: "bg-st-amber-bg text-st-amber-fg border-st-amber-line",
  green: "bg-st-green-bg text-st-green-fg border-st-green-line",
  red: "bg-st-red-bg text-st-red-fg border-st-red-line",
  violet: "bg-st-violet-bg text-st-violet-fg border-st-violet-line",
  orange: "bg-st-orange-bg text-st-orange-fg border-st-orange-line",
  cyan: "bg-st-cyan-bg text-st-cyan-fg border-st-cyan-line",
};

const DOT: Record<Tone, string> = {
  gray: "bg-st-gray-fg",
  blue: "bg-st-blue-fg",
  amber: "bg-st-amber-fg",
  green: "bg-st-green-fg",
  red: "bg-st-red-fg",
  violet: "bg-st-violet-fg",
  orange: "bg-st-orange-fg",
  cyan: "bg-st-cyan-fg",
};

/** Nhãn trạng thái: A chấm + chữ (gọn như sổ), B viên thuốc có nền, C nhãn vuông có viền. */
export function Status({ huong, tone, children }: { huong: Huong; tone: Tone; children: ReactNode }) {
  if (huong === "a") {
    return (
      <span className="inline-flex items-center gap-1.5 text-small whitespace-nowrap">
        <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />
        {children}
      </span>
    );
  }
  return (
    <span
      data-so="nhan"
      className={cn(
        "inline-flex h-6 items-center gap-1.5 border px-2 text-xs font-medium whitespace-nowrap",
        huong === "b" ? "rounded-full border-transparent" : "rounded-sm",
        TONE[tone],
      )}
    >
      {huong === "b" && <span className={cn("size-1.5 rounded-full", DOT[tone])} />}
      {children}
    </span>
  );
}

export function Money({ value, className }: { value: number; className?: string }) {
  return <span className={cn("font-mono whitespace-nowrap tabular-nums", className)}>{money(value)}</span>;
}

export function EmptyBlock({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <Empty className="py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

export function ErrorBlock({ what }: { what: string }) {
  return (
    <Alert variant="destructive" className="my-4">
      <AlertTriangle />
      <AlertTitle>Không tải được {what}</AlertTitle>
      <AlertDescription>
        <p>Máy chủ đang bận hoặc mất kết nối. Dữ liệu cũ không hiện để tránh nhầm. Mã yêu cầu: 7f3a-91c2.</p>
        <Button variant="outline" size="sm" className="mt-2">
          <RotateCw />
          Thử lại
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="flex-1 text-sm font-semibold">{children}</h2>
      {aside}
    </div>
  );
}

/** Nhãn trạng thái của một đơn theo mã trạng thái. */
export function OrderStatus({ huong, status }: { huong: Huong; status: string }) {
  const s = statusOf(status);
  return (
    <Status huong={huong} tone={s.tone}>
      {s.label}
    </Status>
  );
}
