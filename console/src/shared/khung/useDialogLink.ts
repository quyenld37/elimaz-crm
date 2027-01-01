// Khung chi tiết, form nằm trên đường link (?don=…, ?sua=…). Mở từ đâu thì đóng bằng nút hay Back đều về đúng chỗ đó: danh
// sách, khung đang nằm dưới, hoặc màn khác vừa bấm link sang. Đổi bộ lọc, tab không thêm bước lịch sử nào.
import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { patchParams } from "./listState";
import { allowBack } from "./useLeaveBlock";

/** Trước bước đang đứng còn một bước trong CRM (react-router đánh số từng bước; 0 là mở thẳng đường link). */
export const hasStepBack = (): boolean => {
  const s: unknown = window.history.state;
  return typeof s === "object" && s !== null && "idx" in s && typeof s.idx === "number" && s.idx > 0;
};

/** Các đường link đã đi qua trên màn này để tới khung đang mở, gần nhất đứng cuối. Không có: khung mở bằng Link. */
const pathOf = (state: unknown): string[] | undefined =>
  typeof state === "object" && state !== null && "truoc" in state && Array.isArray(state.truoc)
    ? state.truoc.filter((x) => typeof x === "string")
    : undefined;

const textOf = (p: URLSearchParams) => {
  const sorted = new URLSearchParams(p);
  sorted.sort();
  return sorted.toString();
};

/** `openers`: tham số mở một khung; `inside`: tham số chỉ có nghĩa trong khung (tab, khối). Cả hai khai ngoài component. */
export function useDialogLink(openers: readonly string[], inside: readonly string[] = []) {
  const [sp, setSp] = useSearchParams();
  const state: unknown = useLocation().state;
  const navigate = useNavigate();
  // Đường link sau lần đổi gần nhất, kể cả khi chưa vẽ lại: bấm đúp không mở hay lùi hai lần.
  // null: màn đã tháo, việc chạy nền xong trễ không được lùi trang người ta đang xem.
  const live = useRef<{ sp: URLSearchParams; state: unknown } | null>(null);
  useLayoutEffect(() => {
    live.current = { sp, state };
    return () => {
      live.current = null;
    };
  }, [sp, state]);

  const set = (patch: Readonly<Record<string, string>>) => {
    const now = live.current;
    if (now === null) return;
    const next = patchParams(now.sp, patch);
    const has = (p: URLSearchParams, k: string) => (p.get(k) ?? "") !== "";
    const listOf = (p: URLSearchParams) =>
      textOf(patchParams(p, Object.fromEntries([...openers, ...inside].map((k) => [k, ""]))));
    const closes = openers.some((k) => has(now.sp, k) && !has(next, k));
    const opens = openers.some((k) => !has(now.sp, k) && has(next, k));
    const will = openers.some((k) => has(next, k));
    const path = pathOf(now.state);
    const sameList = listOf(now.sp) === listOf(next);

    if (closes) {
      const at = path?.lastIndexOf(textOf(next)) ?? -1;
      const steps =
        path !== undefined && at >= 0
          ? path.length - at
          : path === undefined && !will && sameList && hasStepBack()
            ? 1
            : 0;
      if (steps > 0) {
        live.current = { sp: next, state: null };
        allowBack();
        void navigate(-steps);
        return;
      }
    }
    // Khung này thay khung kia (lưu form xong mở chi tiết) thì không thêm bước.
    const push = opens && !closes;
    const nextState = push
      ? { truoc: [...(path ?? []), textOf(now.sp)] }
      : !will
        ? null
        : // Bộ lọc đổi theo: bước trước không còn là nơi để về.
          path === undefined && !sameList
          ? { truoc: [] }
          : now.state;
    live.current = { sp: next, state: nextState };
    setSp(next, { replace: !push, state: nextState });
  };
  return [sp, set] as const;
}

const PEEK_OPENERS = ["don", "ctv", "hh"];
const PEEK_INSIDE = ["tab", "the", "hh-tt"];
/** Các khung mở tại chỗ trên nhiều màn: đơn (?don), hồ sơ CTV (?ctv), ngăn kéo hoa hồng (?hh). */
export const usePeekLink = () => useDialogLink(PEEK_OPENERS, PEEK_INSIDE);
