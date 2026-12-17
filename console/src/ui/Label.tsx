// Nhãn của màn: Label của shadcn/ui (Radix Label). Bản gốc là flex, chữ 14 đậm vừa, không chọn được chữ; nhãn của CRM
// giữ dáng thẻ <label> cũ (nằm cùng dòng, chữ theo khối cha) và để lớp của màn (.field lưới nhãn trên ô…) quyết dáng.
import type { ComponentProps } from "react";
import { Label as ShadLabel } from "@/components/ui/label";
import { cn } from "./cn";

const RESET = "inline gap-0 text-[length:inherit] leading-[inherit] font-normal select-auto items-[normal]";

export function Label({ className, ...rest }: ComponentProps<typeof ShadLabel>) {
  return <ShadLabel className={cn(RESET, className)} {...rest} />;
}
