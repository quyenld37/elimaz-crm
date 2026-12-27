// Nhãn hội thoại: máy chủ giữ tên màu, màn vẽ bằng sắc của StatusBadge ("edge" là nhãn chỉ có viền).
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { StatusBadge, type Hue } from "./status";

export const TAG_COLORS: readonly { value: string; label: string; hue: Hue | undefined }[] = [
  { value: "soft", label: "Hồng", hue: "fuchsia" },
  { value: "surface", label: "Xám", hue: "gray" },
  { value: "success", label: "Xanh lá", hue: "green" },
  { value: "edge", label: "Viền", hue: undefined },
];

export function TagChip({ name, color, children }: { name: string; color: string; children?: ReactNode }) {
  const known = TAG_COLORS.find((c) => c.value === color) ?? TAG_COLORS[1];
  const box = cn("max-w-full", children !== undefined && "pr-1.5");
  return known?.hue === undefined ? (
    <Badge variant="outline" className={cn("h-6 gap-1.5 rounded-full px-2.5 font-semibold", box)}>
      <span className="truncate">{name}</span>
      {children}
    </Badge>
  ) : (
    <StatusBadge hue={known.hue} className={box} end={children}>
      {name}
    </StatusBadge>
  );
}
