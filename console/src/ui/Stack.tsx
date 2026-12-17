// Xếp dọc theo thang khoảng cách (ux-0312, apps/crm/DESIGN.md mục Layout): khoảng cách giữa các khối đặt bằng `gap` của
// khung cha, không đặt `marginTop` trên từng phần tử trong mã màn. xs 4 · sm 8 · ms 12 · md 16 · lg 24.
import type { ReactNode } from "react";
import { cn } from "./cn";

export type StackGap = "xs" | "sm" | "ms" | "md" | "lg";

const GAP: Record<StackGap, string> = { xs: "gap-1", sm: "gap-2", ms: "gap-3", md: "gap-4", lg: "gap-6" };

export function Stack({ gap = "md", children }: { gap?: StackGap; children: ReactNode }) {
  return (
    <div
      className={cn(
        `ui-stack ui-stack-${gap}`,
        "grid min-w-0 grid-cols-[minmax(0,1fr)] content-start [&>:is(button,a,.ui-btn,.ui-chip,.ui-chip-btn,.ui-seg,label)]:justify-self-start",
        GAP[gap],
      )}
    >
      {children}
    </div>
  );
}
