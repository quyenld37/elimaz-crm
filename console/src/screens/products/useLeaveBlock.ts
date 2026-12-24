// Đang nhập dở mà bấm Back hay một mục menu: hỏi như nút Đóng. Tải lại, đóng tab thì trình duyệt tự hỏi.
// Mỗi lúc chỉ một nơi được dùng (useBlocker của react-router chỉ giữ một), nên popup con trong form không gọi.
import { useEffect, useEffectEvent } from "react";
import { useBlocker } from "react-router";
import type { useLeaveGuard } from "../../shared/khung";

export function useLeaveBlock(leave: Pick<ReturnType<typeof useLeaveGuard>, "isDirty" | "guard">): void {
  const blocker = useBlocker(leave.isDirty);
  const ask = useEffectEvent(leave.guard);
  useEffect(() => {
    if (blocker.state === "blocked") ask(blocker.proceed);
  }, [blocker]);

  const hold = useEffectEvent((e: BeforeUnloadEvent) => {
    if (leave.isDirty()) e.preventDefault();
  });
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      hold(e);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
}
