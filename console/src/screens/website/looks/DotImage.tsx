// Ảnh bộ phối với chấm của từng món: bấm lên ảnh để đặt chấm của món đang chọn, hoặc chọn chấm rồi dùng phím mũi tên.
import type { LookItem } from "../../../api";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { dotAt } from "./lookRules";

const STEP: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const FULL = { left: 0, top: 0, width: 100, height: 100 };

export function DotImage({
  src,
  items,
  active,
  disabled,
  nameOf,
  onActive,
  onDot,
}: {
  src: string;
  items: readonly LookItem[];
  /** Món đang đặt chấm. */
  active: number;
  disabled: boolean;
  nameOf: (productId: string) => string;
  onActive: (i: number) => void;
  onDot: (i: number, at: { x: number; y: number }) => void;
}) {
  return (
    <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-xl border">
      <img
        src={src}
        alt="Ảnh bộ phối"
        className={cn("block h-auto w-full select-none", !disabled && "cursor-crosshair")}
        draggable={false}
        onClick={(e) => {
          if (!disabled && items[active] !== undefined)
            onDot(active, dotAt(e, e.currentTarget.getBoundingClientRect()));
        }}
      />
      {items.map((item, i) => (
        <Button
          key={item.productId}
          size="icon"
          variant={i === active ? "default" : "outline"}
          disabled={disabled}
          aria-label={`Chấm ${String(i + 1)}, ${nameOf(item.productId)}. Phím mũi tên để dời`}
          aria-pressed={i === active}
          className="absolute size-7 transition-none -translate-1/2 rounded-full border-2 border-background text-xs shadow-md after:absolute after:-inset-2 active:not-aria-[haspopup]:-translate-1/2 disabled:opacity-100"
          style={{ left: `${String(item.x)}%`, top: `${String(item.y)}%` }}
          onClick={() => {
            onActive(i);
          }}
          onKeyDown={(e) => {
            const step = STEP[e.key];
            if (step === undefined) return;
            e.preventDefault();
            const far = e.shiftKey ? 5 : 1;
            onActive(i);
            onDot(i, dotAt({ clientX: item.x + step[0] * far, clientY: item.y + step[1] * far }, FULL));
          }}
        >
          {i + 1}
        </Button>
      ))}
    </div>
  );
}
