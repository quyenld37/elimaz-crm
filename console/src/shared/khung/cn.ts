// Ghép class Tailwind (hàm `cn` của shadcn/ui): lớp sau thắng lớp trùng việc ở trước. Báo thêm các cỡ chữ tự đặt tên của
// theme.css (small, big) để không nhầm chúng là màu chữ. Vite, tsconfig và src/lib/utils.ts trỏ `cn` về tệp này.
import { createCn } from "cn/config";

export const cn = createCn({ extend: { theme: { text: ["small", "big"] } } });
