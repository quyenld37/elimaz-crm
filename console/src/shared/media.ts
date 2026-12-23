// Theo dõi mốc màn hình (matchMedia) cho useSyncExternalStore; dùng chung cho khung (shared/khung/list-detail) và màn
// cũ chưa chuyển (Hộp chat), vì màn cũ không được nhập khung (luật crm/khong-dung-bo-cu).

/** Hàm đăng ký cho `useSyncExternalStore`: gọi lại khi màn hình qua mốc `query`. Không có matchMedia (test jsdom) thì
 * không bao giờ gọi lại. */
export function subscribeMedia(query: string): (cb: () => void) => () => void {
  return (cb) => {
    if (typeof window.matchMedia !== "function") return () => undefined;
    const m = window.matchMedia(query);
    m.addEventListener("change", cb);
    return () => {
      m.removeEventListener("change", cb);
    };
  };
}
