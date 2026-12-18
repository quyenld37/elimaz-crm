// Ghép class Tailwind (hàm `cn` của shadcn/ui): bỏ giá trị rỗng, lớp sau thắng lớp trùng việc ở trước. Gói `cn` (thay
// clsx + tailwind-merge, mã gốc shadcn bản 4 nhập `from "cn"`) được báo thang riêng của theme (src/shared/khung/theme.css, src/theme-cu.css) (cỡ chữ 2xs, small,
// md; góc bo r, box, card) để không nhầm `text-md` là màu chữ. Vite và tsconfig trỏ `cn` về tệp này.
import { createCn } from "cn/config";

export const cn = createCn({
  extend: {
    theme: {
      text: ["2xs", "xs", "small", "sm", "base", "md", "lg", "xl", "2xl", "3xl"],
      radius: ["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "r", "box", "card"],
      shadow: ["xs", "sm", "md", "lg", "pop", "focus", "bad"],
    },
  },
});
