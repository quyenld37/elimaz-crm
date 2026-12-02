// Nhấn lâu để vào chế độ chọn nhiều trên điện thoại (Task 646, mockup nhóm Đơn D5, Giao hàng G9). Chỉ ngón tay hay bút
// (chuột có ô chọn riêng); giữ `ms` mà không dịch quá `tolerance` px thì gọi việc. Sau khi đã nhấn lâu, click kế tiếp
// trên cùng phần tử bị chặn (không mở chi tiết, không bật ô chọn bên trong lần nữa). Một lần giữ một lúc cho cả danh
// sách: hook gọi một lần, `bind(việc)` cho từng dòng/thẻ.
import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

export interface LongPressOptions {
  /** Thời gian giữ, mặc định 500 ms. */
  ms?: number;
  /** Dịch quá bấy nhiêu px (đang cuộn) thì hủy, mặc định 10. */
  tolerance?: number;
  /** Tắt (vd. bảng đang tải lại). */
  disabled?: boolean;
}

export interface LongPressHandlers {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onClickCapture: (e: MouseEvent<HTMLElement>) => void;
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
}

export function useLongPress({ ms = 500, tolerance = 10, disabled = false }: LongPressOptions = {}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
    start.current = undefined;
  }, []);
  useEffect(() => cancel, [cancel]);
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);

  return useCallback(
    (onLong: () => void): LongPressHandlers => ({
      onPointerDown: (e) => {
        cancel();
        fired.current = false;
        if (disabled || (e.pointerType !== "touch" && e.pointerType !== "pen")) return;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = setTimeout(() => {
          timer.current = undefined;
          start.current = undefined;
          fired.current = true;
          onLong();
        }, ms);
      },
      onPointerMove: (e) => {
        const s = start.current;
        if (s === undefined) return;
        if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > tolerance) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onClickCapture: (e) => {
        if (!fired.current) return;
        fired.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
      onContextMenu: (e) => {
        // Android mở menu ngữ cảnh khi giữ lâu: chặn khi đang giữ hay vừa nhấn lâu xong.
        if (start.current !== undefined || fired.current) e.preventDefault();
      },
    }),
    [cancel, disabled, ms, tolerance],
  );
}
