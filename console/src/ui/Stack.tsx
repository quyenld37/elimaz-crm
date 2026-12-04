// Xếp dọc theo thang khoảng cách (ux-0312, apps/crm/DESIGN.md mục Layout): khoảng cách giữa các khối đặt bằng `gap` của
// khung cha, không đặt `marginTop` trên từng phần tử trong mã màn. xs 4 · sm 8 · ms 12 · md 16 · lg 24.
import type { ReactNode } from "react";

export type StackGap = "xs" | "sm" | "ms" | "md" | "lg";

export function Stack({ gap = "md", children }: { gap?: StackGap; children: ReactNode }) {
  return <div className={`ui-stack ui-stack-${gap}`}>{children}</div>;
}
