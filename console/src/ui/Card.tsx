// Khung "thẻ" của màn (lớp .card cũ của mockup M1): Card của shadcn/ui, chỉnh theo DESIGN.md qua className (viền mảnh
// màu rule, bo 12, đệm 24 / 16 dưới 760px, không bóng, không cắt nội dung tràn như menu, viền focus). `as="section"`
// giữ nghĩa vùng có tên (role region) khi màn cũ dùng <section> có aria-label.
import type { ReactNode } from "react";
import { Card as ShadCard } from "@/components/ui/card";
import { cn } from "./cn";

const LOOK =
  "card block min-w-0 gap-0 overflow-visible rounded-box border border-rule bg-paper p-6 text-[length:inherit] ring-0 max-md:p-4";

export interface CardProps {
  as?: "div" | "section";
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-busy"?: boolean;
  "data-testid"?: string;
  children?: ReactNode;
}

export function Card({ as = "div", className, children, ...rest }: CardProps) {
  const named = rest["aria-label"] !== undefined || rest["aria-labelledby"] !== undefined;
  return (
    <ShadCard className={cn(LOOK, className)} role={as === "section" && named ? "region" : undefined} {...rest}>
      {children}
    </ShadCard>
  );
}
