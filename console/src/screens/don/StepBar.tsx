// Thanh tiến trình của đơn (mẫu đã chốt 19/12, khung1812 man=don719): Tạo đơn → (Duyệt giảm giá) → Xác nhận → Gửi hãng
// → Giao xong. Đơn hủy, hoàn không có thanh. Dùng chung cho khung chi tiết thật và bản mẫu.
import { Check } from "lucide-react";
import type { OrderLabel } from "../../api";
import { cn } from "cn";
import { OneLine } from "../../shared/khung";

const BEFORE: readonly OrderLabel[] = [
  "draft",
  "new",
  "awaiting_customer",
  "out_of_stock",
  "awaiting_discount_approval",
];
const SHIP: readonly OrderLabel[] = ["confirmed", "packing", "packed", "sending", "awaiting_pickup"];

export function orderSteps(label: OrderLabel): { names: string[]; at: number } | null {
  if (label === "cancelled" || label === "cancel_requested" || label === "returned") return null;
  const approval = label === "awaiting_discount_approval";
  const names = ["Tạo đơn", ...(approval ? ["Duyệt giảm giá"] : []), "Xác nhận", "Gửi hãng", "Giao xong"];
  const at = BEFORE.includes(label)
    ? 1
    : SHIP.includes(label)
      ? names.length - 2
      : label === "delivered"
        ? names.length
        : names.length - 1;
  return { names, at };
}

export function StepBar({ label }: { label: OrderLabel }) {
  const s = orderSteps(label);
  if (s === null) return null;
  return (
    <ol aria-label="Tiến trình đơn" className="flex min-w-0 items-center gap-2 text-sm">
      {s.names.map((n, i) => {
        const done = i < s.at;
        const now = i === s.at;
        return (
          <li
            key={n}
            className={cn(
              "flex min-w-0 items-center gap-2",
              i < s.names.length - 1 && "flex-1",
              now && "shrink-0 basis-auto",
            )}
            aria-current={now ? "step" : undefined}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium",
                done && "border-primary bg-primary text-primary-foreground",
                now && "border-primary text-primary",
                !done && !now && "text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            {/* Khung hẹp (điện thoại): chỉ ghi tên bước đang làm, bước khác chỉ còn số. */}
            <OneLine text={n} className={cn(now ? "font-medium" : "text-muted-foreground @max-lg:sr-only")} />
            {i < s.names.length - 1 && (
              <span className={cn("h-px min-w-3 flex-1", done ? "bg-primary" : "bg-border")} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
