// Popup một khách nằm trên đường link của danh sách: ?khach=<mã nội bộ>&the=mua&ky=…&loai=…; form thêm, sửa: ?sua=moi
// hoặc ?sua=<mã nội bộ>. Chỉ có mã, không tên, SĐT.

/** Sửa vài tham số, giữ phần còn lại (tab, ô số, số trang của danh sách); giá trị rỗng là bỏ. */
export function patchParams(prev: URLSearchParams, patch: Readonly<Record<string, string>>): URLSearchParams {
  const next = new URLSearchParams(prev);
  for (const [k, v] of Object.entries(patch)) {
    if (v === "") next.delete(k);
    else next.set(k, v);
  }
  return next;
}

/** Mở (hay đóng, id rỗng) popup: về tab Thông tin, bỏ lọc lịch sử mua của khách trước. */
export const openPatch = (id: string) => ({ khach: id, the: "", ky: "", loai: "", sua: "" });
