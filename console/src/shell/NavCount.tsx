// Số việc chờ của một màn: màn khai `badge: <NavCount n late />` trong route.tsx; NavCount chỉ báo số lên vỏ qua
// NavCountSink, vỏ cộng rồi vẽ ở mục menu.
import { createContext, useContext, useEffect } from "react";

export interface NavCountProps {
  /** Số việc đang chờ. */
  n: number;
  /** Số việc cần xử lý gấp trong n (tùy chọn): có thì huy hiệu đỏ. */
  late?: number;
}

export const NavCountSink = createContext<((n: number, late: number) => void) | null>(null);

export function NavCount({ n, late = 0 }: NavCountProps) {
  const sink = useContext(NavCountSink);
  useEffect(() => {
    sink?.(n, late);
  }, [sink, n, late]);
  return null;
}
