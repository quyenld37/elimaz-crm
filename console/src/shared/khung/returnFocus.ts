import { useState } from "react";

/**
 * Hộp thoại được dựng khi mở, tháo khi đóng nên Radix không biết nút đã mở nó (không có DialogTrigger), focus rơi về
 * body. Nhớ phần tử đang focus lúc mở; đóng thì trả về, nếu nó còn trên trang. Dùng cho onCloseAutoFocus.
 */
export function useReturnFocus() {
  const [opener] = useState(() => document.activeElement);
  return (e: Event) => {
    if (!(opener instanceof HTMLElement) || !opener.isConnected) return;
    e.preventDefault();
    opener.focus();
  };
}
