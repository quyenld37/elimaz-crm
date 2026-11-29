import { useEffect, useState } from "react";

/** Giờ hiện tại (ms) cho chữ "vừa xong", "quá hạn …", làm mới mỗi 30 giây; không gọi Date.now trong lúc vẽ. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}
