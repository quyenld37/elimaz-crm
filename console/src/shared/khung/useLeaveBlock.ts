// Đang nhập dở mà bấm Back hay một mục menu: hỏi như nút Đóng. Tải lại, đóng tab thì trình duyệt tự hỏi.
// react-router chỉ giữ một useBlocker mỗi lúc, nên chỉ vỏ app gọi nó (useRouterLeaveBlock); form chỉ ghi tên vào danh
// sách (useLeaveBlock), nên popup con mở từ trong form khác vẫn được hỏi.
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { useBlocker } from "react-router";
import type { useLeaveGuard } from "./FullDialog";

type Leave = Pick<ReturnType<typeof useLeaveGuard>, "setDirty" | "isDirty" | "guard">;

/** Các form đang mở, mở sau đứng cuối. */
const forms: RefObject<Leave>[] = [];
const dirtyForm = () => forms.findLast((f) => f.current.isDirty())?.current;

/** Hỏi từng form còn chữ chưa lưu, form nằm trên trước; hết thì đi. */
function ask(go: () => void): void {
  const form = dirtyForm();
  if (form === undefined) go();
  else {
    form.guard(() => {
      ask(go);
    });
  }
}

/** Thứ đang sửa không còn (vừa xóa): rời đi không hỏi. */
export function forgetLeave(): void {
  for (const f of forms) f.current.setDirty(false);
}

export function useLeaveBlock(leave: Leave): void {
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useEffect(() => {
    forms.push(latest);
    return () => {
      forms.splice(forms.indexOf(latest), 1);
    };
  }, []);
}

const isAnyDirty = () => dirtyForm() !== undefined;

export function useRouterLeaveBlock(): void {
  const blocker = useBlocker(isAnyDirty);
  const onBlocked = useEffectEvent(ask);
  useEffect(() => {
    if (blocker.state === "blocked") onBlocked(blocker.proceed);
  }, [blocker]);

  useEffect(() => {
    const hold = (e: BeforeUnloadEvent) => {
      if (isAnyDirty()) e.preventDefault();
    };
    window.addEventListener("beforeunload", hold);
    return () => {
      window.removeEventListener("beforeunload", hold);
    };
  }, []);
}
