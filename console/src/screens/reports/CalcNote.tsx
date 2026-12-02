// "Cách tính ▾" (B4, mockup nhom-bao-cao-tien.html): câu giải thích cách tính của một báo cáo gom vào một mục bấm mới mở,
// dưới bảng. Dùng thẻ <details> của trình duyệt: chữ vẫn nằm trong trang (đọc được bằng bàn phím và trình đọc màn hình).
import type { ReactNode } from "react";

export function CalcNote({ children }: { children: ReactNode }) {
  return (
    <details className="rp-calc">
      <summary>Cách tính</summary>
      <div className="rp-calc-body stack-sm">{children}</div>
    </details>
  );
}
