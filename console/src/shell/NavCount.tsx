// Số đếm cạnh mục menu (HV02 của mockup M3, docs/mockups/m3/khung.js, m3.css .nav-n): màn khai `badge: <NavCount … />`
// trong route.tsx, tự lấy số (và nghe báo hiệu) rồi truyền vào. 0 → không vẽ gì; có việc quá hạn → nền đỏ. Câu cho
// trình đọc màn hình nằm trong chữ ẩn (thẻ span không nhận aria-label).
// K1 (Task 577): mục cha của menu hiện tổng số của các mục con; NavCount báo số của mình lên khung qua NavCountSink.
import { createContext, useContext, useEffect } from "react";

export interface NavCountProps {
  /** Số việc đang chờ. */
  n: number;
  /** Số việc quá hạn trong n (tùy chọn). */
  late?: number;
}

/** Khung cấp hàm nhận số của một mục con (n, late); ngoài khung (test riêng một màn) không có. */
export const NavCountSink = createContext<((n: number, late: number) => void) | null>(null);

/** Số lớn hơn 99 hiện "99+" để chip không nới rộng menu; câu cho trình đọc vẫn nói số thật. */
export function countLabel(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** Chỉ vẽ chip số: 0 → không vẽ gì. */
export function NavCountChip({ n, late = 0 }: NavCountProps) {
  if (n <= 0) return null;
  const said = late > 0 ? `${String(n)} việc, ${String(late)} quá hạn` : `${String(n)} việc`;
  return (
    <>
      <span className={late > 0 ? "nav-n is-late" : "nav-n"} aria-hidden="true">
        {countLabel(n)}
      </span>
      <span className="sr-only">{`, ${said}`}</span>
    </>
  );
}

export function NavCount({ n, late = 0 }: NavCountProps) {
  const sink = useContext(NavCountSink);
  useEffect(() => {
    sink?.(n, late);
  }, [sink, n, late]);
  return <NavCountChip n={n} late={late} />;
}
