// Nhãn hội thoại dạng chip có chấm màu (mockup hộp chat mới ux-1612): dùng ở dòng hội thoại, thanh thẻ nhanh dưới khung
// chat và khung Thông tin. Màu chấm theo màu của nhãn (soft, surface, success, edge).
import type { ReactNode } from "react";
import { cn } from "../../ui/cn";

const DOT: Readonly<Record<string, string>> = {
  soft: "bg-primary",
  surface: "bg-label",
  success: "bg-success",
  edge: "bg-warn",
};

export function tagDotClass(color: string): string {
  return DOT[color] ?? "bg-label";
}

/** Chip tĩnh (không bấm): viền mảnh, chấm màu, chữ đậm vừa. */
export function TagDot({ color, children, className }: { color: string; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 max-w-36 min-w-0 shrink items-center gap-1 rounded-full border border-rule bg-paper px-2 text-xs font-semibold text-ink",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", tagDotClass(color))} />
      <span className="truncate">{children}</span>
    </span>
  );
}
