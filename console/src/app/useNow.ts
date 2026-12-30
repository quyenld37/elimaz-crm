import { useEffect, useState } from "react";

/** Giờ hiện tại (ms) cho chữ "vừa xong", "quá hạn …", làm mới mỗi 30 giây (đồng hồ đếm giây thì truyền nhịp riêng); không gọi Date.now trong lúc vẽ. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      clearInterval(t);
    };
  }, [everyMs]);
  return now;
}
