// Rời trang khi chưa lưu (Task 568, HV24): đổi trang trong ứng dụng thì hỏi "Bỏ N thay đổi chưa lưu?" (Ở lại / Bỏ thay
// đổi); đóng thẻ hay tải lại thì dùng hộp hỏi của trình duyệt. Chỉ chặn khi đổi đường dẫn (đổi bộ lọc trên cùng trang
// không bị chặn). Cần router dạng dữ liệu (createBrowserRouter, createMemoryRouter): useBlocker không chạy trong BrowserRouter.
import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { ask } from "./dialogHost";

export interface UnsavedGuardOptions {
  /** Số thay đổi chưa lưu, hiện trong câu hỏi. */
  count?: number;
  /** Liệt kê thay đổi, vd. "Giá bán, tên mẫu, 1 ảnh mới". */
  detail?: string;
}

export function useUnsavedGuard(dirty: boolean, opts: UnsavedGuardOptions = {}): void {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });
  const asking = useRef(false);

  useEffect(() => {
    if (blocker.state !== "blocked" || asking.current) return;
    asking.current = true;
    const { count, detail } = optsRef.current;
    void ask({
      title: count !== undefined ? `Bỏ ${String(count)} thay đổi chưa lưu?` : "Bỏ thay đổi chưa lưu?",
      body: detail,
      tone: "warn",
      actions: [
        { value: "stay", label: "Ở lại", variant: "secondary" },
        { value: "drop", label: "Bỏ thay đổi", variant: "danger-line" },
      ],
      focusValue: "stay",
    }).then((pick) => {
      asking.current = false;
      if (pick === "drop") blocker.proceed();
      else blocker.reset();
    });
  }, [blocker]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [dirty]);
}
