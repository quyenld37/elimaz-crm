// Ghép class Tailwind (hàm `cn` của shadcn/ui): bỏ giá trị rỗng, lớp sau thắng lớp trùng việc ở trước. tailwind-merge
// được báo thang riêng của src/theme.css (cỡ chữ 2xs, small, md; góc bo r, box, card) để không nhầm `text-md` là màu chữ.
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["2xs", "xs", "small", "sm", "base", "md", "lg", "xl", "2xl", "3xl"],
      radius: ["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "r", "box", "card"],
      shadow: ["xs", "sm", "md", "lg", "pop", "focus", "bad"],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
