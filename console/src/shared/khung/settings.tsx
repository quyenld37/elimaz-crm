// Khung chung của mọi màn cài đặt (Task 726, kế hoạch bước 4 mục 4: màn cài đặt của 727, 730, 732, 733, 735 dùng lại,
// không tự dựng kiểu riêng). Một cột đọc dễ (tối đa 3xl) cạnh mục lục cài đặt (shell/SettingsToc), các khối là Section; mỗi cài
// đặt là một hàng: tên + một câu mô tả bên trái, ô nhập bên phải (điện thoại: xếp dọc).
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "cn";
import { PageHeader } from "./page-header";

export function SettingsPage({
  title,
  aside,
  actions,
  children,
}: {
  title: string;
  /** Một câu dưới tên màn (áp cho gì, từ lúc nào). */
  aside?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title={title}
        {...(aside === undefined ? {} : { aside })}
        {...(actions === undefined ? {} : { actions })}
      />
      {children}
    </div>
  );
}

/** Một cài đặt trong Section: tên (gắn với ô qua htmlFor), mô tả, ô nhập kèm chữ gợi ý hoặc lỗi. */
export function SettingRow({
  title,
  desc,
  htmlFor,
  children,
  className,
}: {
  title: string;
  desc?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 gap-2 border-b py-3 first:pt-0 last:border-b-0 last:pb-0 sm:grid-cols-2 sm:gap-6",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={htmlFor}>{title}</Label>
        {desc !== undefined && <p className="text-sm text-muted-foreground">{desc}</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </div>
  );
}
