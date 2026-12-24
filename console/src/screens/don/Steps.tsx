// Các mốc nối bằng một đường kẻ dọc, mới nhất ở trên: lịch trình của đơn và hành trình của vận đơn.
import type { ReactNode } from "react";
import { cn } from "cn";

export interface StepItem {
  key: string;
  title: ReactNode;
  /** Ai làm, lúc nào. */
  meta: ReactNode;
  body?: ReactNode;
}

export function Steps({ items }: { items: readonly StepItem[] }) {
  return (
    <ol className="flex flex-col">
      {items.map((it, i) => (
        <li key={it.key} className="relative flex gap-3 pb-5 last:pb-0">
          {i < items.length - 1 && <span aria-hidden className="absolute top-3 bottom-0 left-[5px] w-px bg-border" />}
          <span
            aria-hidden
            className={cn(
              "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-background",
              i === 0 ? "bg-primary" : "bg-muted-foreground/40",
            )}
          />
          <div className="min-w-0 flex-1">
            <div className={cn("break-words", i === 0 ? "font-semibold" : "font-medium")}>{it.title}</div>
            {it.body !== undefined && <div className="text-small break-words">{it.body}</div>}
            <div className="text-xs text-foreground-mid">{it.meta}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
