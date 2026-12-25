// Đang nhập dở mà bấm Back hay một mục menu: hỏi như nút Đóng. Tải lại, đóng tab thì trình duyệt tự hỏi.
// react-router chỉ giữ một useBlocker mỗi lúc, nên chỉ vỏ app gọi nó (useRouterLeaveBlock); form chỉ ghi tên vào danh
// sách (useLeaveBlock), nên popup con mở từ trong form khác vẫn được hỏi.
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { useBlocker, useLocation } from "react-router";
import type { useLeaveGuard } from "./FullDialog";

type Leave = Pick<ReturnType<typeof useLeaveGuard>, "setDirty" | "isDirty" | "guard">;

interface Entry {
  leave: Leave;
  /** Đổi tab, bộ lọc trong cùng màn thì không mất gì: chỉ hỏi khi rời hẳn màn. */
  keptOnPage: boolean;
}

/** Các form đang mở, mở sau đứng cuối. */
const forms: RefObject<Entry>[] = [];
const dirtyForm = (samePage = false) =>
  forms.findLast((f) => !(samePage && f.current.keptOnPage) && f.current.leave.isDirty())?.current.leave;

/** Hỏi từng form còn chữ chưa lưu, form nằm trên trước; hết thì đi. */
function ask(go: () => void, samePage: boolean): void {
  const form = dirtyForm(samePage);
  if (form === undefined) go();
  else {
    form.guard(() => {
      ask(go, samePage);
    });
  }
}

/** Thứ đang sửa không còn (vừa xóa): rời đi không hỏi. */
export function forgetLeave(): void {
  for (const f of forms) f.current.leave.setDirty(false);
}

export function useLeaveBlock(leave: Leave, { keptOnPage = false } = {}): void {
  const latest = useRef<Entry>({ leave, keptOnPage });
  useEffect(() => {
    latest.current = { leave, keptOnPage };
  });
  useEffect(() => {
    forms.push(latest);
    return () => {
      forms.splice(forms.indexOf(latest), 1);
    };
  }, []);
}

export function useRouterLeaveBlock(): void {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirtyForm(currentLocation.pathname === nextLocation.pathname) !== undefined,
  );
  const { pathname } = useLocation();
  const onBlocked = useEffectEvent((go: () => void, to: string) => {
    ask(go, to === pathname);
  });
  useEffect(() => {
    if (blocker.state === "blocked") onBlocked(blocker.proceed, blocker.location.pathname);
  }, [blocker]);

  useEffect(() => {
    const hold = (e: BeforeUnloadEvent) => {
      if (dirtyForm() !== undefined) e.preventDefault();
    };
    window.addEventListener("beforeunload", hold);
    return () => {
      window.removeEventListener("beforeunload", hold);
    };
  }, []);
}
