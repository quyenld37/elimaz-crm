// Đầu màn của giao diện mới (Task 716): tên màn, số đếm, nút bên phải. Nút tự xuống hàng khi chật; nút bị ẩn vì thiếu
// quyền thì không để lỗ hổng (các nút còn lại dồn về phải).
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "cn";

export function PageHeader({
  title,
  aside,
  actions,
  className,
}: {
  title: string;
  /** Chữ nhỏ cạnh tên (số đếm, mô tả ngắn). */
  aside?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold wrap-anywhere max-md:sr-only">{title}</h1>
        {aside !== undefined && <p className="text-sm text-muted-foreground max-md:hidden">{aside}</p>}
      </div>
      {actions !== undefined && (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 [&_[data-slot=button]]:h-ctl">
          {actions}
        </div>
      )}
    </div>
  );
}

/** Hàng bộ lọc: các ô tự xuống hàng khi chật, không bao giờ cuộn ngang. */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-2",
        // Cỡ ô, nút theo màn mẫu (cao 36px, nền trắng trên nền trang).
        "[&_[data-slot=input-group]]:h-ctl [&_[data-slot=select-trigger]]:h-ctl! [&_[data-slot=select-trigger]]:bg-background",
        "[&_[data-slot=button]]:h-ctl [&_[data-slot=button][data-variant=outline]]:bg-background",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Khối có tiêu đề trong chi tiết (Sản phẩm, Khách, Lịch sử…): Card của shadcn theo màn mẫu (đầu có vạch dưới). */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("min-w-0 gap-0 py-0 shadow-none", className)}>
      <CardHeader className="flex min-h-11 flex-wrap items-center gap-2 border-b py-3">
        <CardTitle className="min-w-0 flex-1 text-sm">{title}</CardTitle>
        {aside}
      </CardHeader>
      <CardContent className="min-w-0 px-4 py-3">{children}</CardContent>
    </Card>
  );
}
