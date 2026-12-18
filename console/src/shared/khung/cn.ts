// Ghép class Tailwind (hàm `cn` của shadcn/ui): bỏ giá trị rỗng, lớp sau thắng lớp trùng việc ở trước. Gói `cn` (thay
// clsx + tailwind-merge, mã gốc shadcn bản 4 nhập `from "cn"`) được báo các thang tự đặt tên để không nhầm `text-small`
// là màu chữ (rồi bỏ mất màu chữ đứng trước). Vite, tsconfig và components.json (aliases.utils qua src/lib/utils.ts)
// trỏ `cn` về tệp này (Task 718, bước 3: khung không còn dựa vào bộ cũ src/ui).
// Thang của theme mới src/shared/khung/theme.css: chữ 2xs, small. Các tên còn lại (chữ md; góc r, box, card; bóng pop,
// focus, bad) là của theme cũ src/theme-cu.css, giữ để component shadcn dùng chung với màn cũ ghép lớp y như trước; bỏ ở
// bước 5 cùng theme cũ.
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
