// Danh sách có khung chi tiết, form nằm trên đường link (?don=…, ?sua=…). Mở khung thêm một bước lịch sử để Back của
// trình duyệt về danh sách; đóng bằng nút thì lùi đúng bước đó. Đổi bộ lọc không thêm bước nào.
import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { patchParams } from "./listState";
import { allowBack } from "./useLeaveBlock";

/** location.state của khung mở ngay từ danh sách; đặt vào `state` của Link mở khung. */
export const OPENED_HERE = { moTaiCho: true };
const openedHere = (state: unknown) => typeof state === "object" && state !== null && "moTaiCho" in state;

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
    const isOpen = (p: URLSearchParams) => openers.some((k) => (p.get(k) ?? "") !== "");
    const listOf = (p: URLSearchParams) =>
      patchParams(p, Object.fromEntries([...openers, ...inside].map((k) => [k, ""]))).toString();
    const next = patchParams(now.sp, patch);
    const was = isOpen(now.sp);
    const will = isOpen(next);
    // Bộ lọc đổi theo (lưu đơn mới thì bỏ lọc): bước trước là danh sách cũ, không lùi về đó.
    const back = openedHere(now.state) && listOf(now.sp) === listOf(next);
    if (was && !will && back) {
      live.current = { sp: next, state: null };
      allowBack();
      void navigate(-1);
      return;
    }
    const nextState = !will ? null : !was ? OPENED_HERE : openedHere(now.state) && !back ? null : now.state;
    live.current = { sp: next, state: nextState };
    setSp(next, { replace: was || !will, state: nextState });
  };
  return [sp, set] as const;
}

const PEEK_OPENERS = ["don", "ctv", "hh"];
const PEEK_INSIDE = ["tab", "the", "hh-tt"];
/**
 * Các khung mở chồng nhau được trên một màn: đơn (?don), hồ sơ CTV (?ctv), ngăn kéo hoa hồng (?hh). Khai chung để đóng
 * khung trên thì khung dưới còn, đóng khung cuối mới lùi.
 */
export const usePeekLink = () => useDialogLink(PEEK_OPENERS, PEEK_INSIDE);
