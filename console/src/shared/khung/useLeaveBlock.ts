// Đang nhập dở mà bấm Back hay một mục menu: hỏi như nút Đóng. Tải lại, đóng tab thì trình duyệt tự hỏi.
// react-router chỉ giữ một useBlocker mỗi lúc, nên chỉ vỏ app gọi nó (useRouterLeaveBlock); form chỉ ghi tên vào danh
// sách (useLeaveBlock), nên popup con mở từ trong form khác vẫn được hỏi.
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import { NavigationType, useBlocker, useLocation } from "react-router";
import type { useLeaveGuard } from "./FullDialog";

type Leave = Pick<ReturnType<typeof useLeaveGuard>, "setDirty" | "isDirty" | "guard">;

interface Entry {
  leave: Leave;
  /** Đổi tab, bộ lọc trong cùng màn thì không mất gì: chỉ hỏi khi rời hẳn màn. */
  keptOnPage: boolean;
  /** Trong cùng màn, đường link nào vẫn giữ chữ đang sửa (ví dụ chỉ đổi ô so sánh). */
  keeps: ((search: string) => boolean) | undefined;
}

/** Nơi sắp tới nằm cùng màn: phần sau dấu ? của nó. */
type SamePage = string | null;

/** Các form đang mở, mở sau đứng cuối. */
const forms: RefObject<Entry>[] = [];
const survives = ({ keptOnPage, keeps }: Entry, to: SamePage) => to !== null && (keptOnPage || keeps?.(to) === true);
const dirtyForm = (to: SamePage = null) =>
  forms.findLast((f) => !survives(f.current, to) && f.current.leave.isDirty())?.current.leave;

/** Hỏi từng form còn chữ chưa lưu, form nằm trên trước; hết thì đi. */
function ask(go: () => void, to: SamePage): void {
  const form = dirtyForm(to);
  if (form === undefined) go();
  else {
    form.guard(() => {
      ask(go, to);
    });
  }
}

/** Chữ dở giữ trong bộ nhớ, đi đâu trong CRM cũng còn: chỉ hỏi khi tải lại, đóng tab. */
const kept = new Set<() => boolean>();
export function holdUnload(busy: () => boolean): void {
  kept.add(busy);
}
/** Đang nạp lại trang vì đăng xuất, đổi người: không hỏi gì nữa. */
export function letUnload(): void {
  kept.clear();
}

/** Thứ đang sửa không còn (vừa xóa): rời đi không hỏi. */
export function forgetLeave(): void {
  for (const f of forms) f.current.leave.setDirty(false);
}

let allowed = false;
/**
 * Gọi ngay trước navigate(-1) khi tự đóng form: đã hỏi xong thì cho lùi luôn. Lùi trang tới trễ một nhịp, form kịp vẽ
 * lại và báo còn chữ dở lần nữa.
 */
export function allowBack(): void {
  allowed = dirtyForm() === undefined;
}

export function useLeaveBlock(
  leave: Leave,
  { keptOnPage = false, keeps }: { keptOnPage?: boolean; keeps?: (search: string) => boolean } = {},
): void {
  const latest = useRef<Entry>({ leave, keptOnPage, keeps });
  useEffect(() => {
    latest.current = { leave, keptOnPage, keeps };
  });
  useEffect(() => {
    forms.push(latest);
    return () => {
      forms.splice(forms.indexOf(latest), 1);
    };
  }, []);
}

export function useRouterLeaveBlock(): void {
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const pass = allowed && historyAction === NavigationType.Pop;
    allowed = false;
    return (
      !pass && dirtyForm(currentLocation.pathname === nextLocation.pathname ? nextLocation.search : null) !== undefined
    );
  });
  const { pathname } = useLocation();
  const onBlocked = useEffectEvent((go: () => void, to: { pathname: string; search: string }) => {
    ask(go, to.pathname === pathname ? to.search : null);
  });
  useEffect(() => {
    if (blocker.state === "blocked") onBlocked(blocker.proceed, blocker.location);
  }, [blocker]);

  useEffect(() => {
    const hold = (e: BeforeUnloadEvent) => {
      if (dirtyForm() !== undefined || [...kept].some((busy) => busy())) e.preventDefault();
    };
    window.addEventListener("beforeunload", hold);
    return () => {
      window.removeEventListener("beforeunload", hold);
    };
  }, []);
}
