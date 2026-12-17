// Bản ghi đang mở trong DetailDialog của một danh sách, giữ ở tham số URL `?<key>=<id>` (Task 714, chủ shop chốt 17/12;
// mẫu đầu là ?ma= của Mã giảm giá). Mở thêm một bước lịch sử nên nút Quay lại của trình duyệt đóng hộp; F5 hay link chép
// mở lại đúng hộp. Đóng bằng ✕/Esc: hộp vừa mở trong app (bước PUSH) thì lùi một bước, để lịch sử không còn bước danh
// sách lặp (Quay lại lần sau "bấm không ăn"); mở từ link chép, F5 (POP, REPLACE) thì thay bước đó. Màn danh sách không
// đổi route nên lọc, tab, trang đang xem giữ nguyên.
import { NavigationType, useNavigate, useNavigationType, useSearchParams } from "react-router";

export interface DetailParam {
  /** Id đang mở, null khi hộp đóng. */
  id: string | null;
  open: (id: string) => void;
  close: () => void;
  /** Địa chỉ tương đối mở id (cho <Link>: bấm giữa mở tab mới đúng hộp). */
  href: (id: string) => string;
}

export function useDetailParam(key: string): DetailParam {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const withId = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id === null) next.delete(key);
    else next.set(key, id);
    return next;
  };
  return {
    id: params.get(key),
    open: (id) => {
      setParams(withId(id));
    },
    close: () => {
      if (navType === NavigationType.Push && params.has(key)) void navigate(-1);
      else setParams(withId(null), { replace: true });
    },
    href: (id) => `?${withId(id).toString()}`,
  };
}
